import {validateOptionText} from './config.js';
import {isIntegerDesignField} from './design.js';
export const KEYFRAME_EASINGS=Object.freeze(['linear','ease-in','ease-out','ease-in-out']);

const EASING_ALIASES=Object.freeze({
  linear:'linear',Linear:'linear',
  'ease-in':'ease-in','Ease In':'ease-in',easeIn:'ease-in',
  'ease-out':'ease-out','Ease Out':'ease-out',easeOut:'ease-out',
  'ease-in-out':'ease-in-out','Ease In Out':'ease-in-out',easeInOut:'ease-in-out'
});
const BLOCKED_SEGMENTS=new Set(['__proto__','prototype','constructor']);
const OPTION_PROPERTIES=new Set(['value','label','leftText','rightText','position','scale','opacity']);
const LAYER_PROPERTIES=new Set(['position','x','y','scale','scaleX','scaleY','rotation','opacity','text','effects']);

const clone=value=>{
  if(value===undefined)return undefined;
  if(typeof structuredClone==='function')return structuredClone(value);
  return JSON.parse(JSON.stringify(value));
};
const finite=(value,label)=>{
  const number=Number(value);
  if(!Number.isFinite(number))throw new Error(`${label}需为有效数值。`);
  return number;
};
const createId=(prefix='kf')=>`${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,9)}`;

export function parseKeyframePath(path){
  const segments=Array.isArray(path)?path.map(String):String(path??'').startsWith('/')
    ?String(path).slice(1).split('/').map(part=>part.replace(/~1/g,'/').replace(/~0/g,'~'))
    :String(path??'').split('.');
  if(!segments.length||segments.some(segment=>!segment||BLOCKED_SEGMENTS.has(segment)))throw new Error('关键帧参数路径无效。');
  return segments;
}

// Preserve segment boundaries when an ID contains the dot separator.
export function formatKeyframePath(parts){
  if(!parts.some(part=>part.includes('.')))return parts.join('.');
  return '/'+parts.map(part=>part.replaceAll('~','~0').replaceAll('/','~1')).join('/');
}

export function isSupportedKeyframePath(path){
  let parts;
  try{parts=parseKeyframePath(path);}catch{return false;}
  if(parts[0]==='design')return parts.length===2&&/^[\w-]+$/u.test(parts[1]);
  if(parts[0]==='effects')return parts.length===2&&/^[\w-]+$/u.test(parts[1]);
  if(parts[0]==='options'){
    if(parts.length<3||!parts[1])return false;
    if(parts[2]==='effects')return parts.length===4&&/^[\w-]+$/u.test(parts[3]);
    if(parts[2]==='position')return parts.length===3||(parts.length===4&&['x','y'].includes(parts[3]));
    return parts.length===3&&OPTION_PROPERTIES.has(parts[2]);
  }
  if(parts[0]==='layers'){
    if(parts.length<3||!parts[1])return false;
    if(parts[2]==='effects')return parts.length===4&&/^[\w-]+$/u.test(parts[3]);
    if(parts[2]==='position')return parts.length===3||(parts.length===4&&['x','y'].includes(parts[3]));
    return parts.length===3&&LAYER_PROPERTIES.has(parts[2]);
  }
  return false;
}

export function easingValue(name,progress){
  const easing=EASING_ALIASES[name];
  if(!easing)throw new Error('关键帧缓动类型无效。');
  const t=Math.max(0,Math.min(1,finite(progress,'缓动进度')));
  if(easing==='ease-in')return t*t;
  if(easing==='ease-out')return 1-(1-t)*(1-t);
  if(easing==='ease-in-out')return t<.5?2*t*t:1-Math.pow(-2*t+2,2)/2;
  return t;
}

function normalizeValue(value,path){
  const parts=parseKeyframePath(path),property=parts.at(-1);
  if(property==='position'){
    if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('位置关键帧需包含 x、y。');
    return{x:finite(value.x,'位置 x'),y:finite(value.y,'位置 y')};
  }

  if(parts[0]==='options' && ['value','label','leftText','rightText'].includes(property)){
    return validateOptionText(property,value);
  }
  if(parts[0]==='design' && property==='labelGlowStrength'){
    const strength=finite(value,'光晕强度');
    if(strength<0||strength>4)throw new Error('选项光晕强度需在 0–4 之间。');
    return strength;
  }
  if(['label','value','text'].includes(property)){
    if(typeof value!=='string')throw new Error('文字关键帧的值需为字符串。');
    if(Array.from(value).length>256)throw new Error('文字关键帧不能超过 256 个字符。');
    return value;
  }
  if(typeof value==='boolean')return value;
  return finite(value,'关键帧值');
}

export function normalizeKeyframe(keyframe,{duration=Infinity}={}){
  if(!keyframe||typeof keyframe!=='object'||Array.isArray(keyframe))throw new Error('关键帧格式无效。');
  const id=String(keyframe.id??'').trim();
  if(!id||id.length>96)throw new Error('关键帧缺少有效标识。');
  const path=String(keyframe.path??'').trim();
  if(!isSupportedKeyframePath(path))throw new Error(`不支持的关键帧参数路径：${path||'（空）'}。`);
  const time=finite(keyframe.time,'关键帧时间');
  if(time<0||time>duration+1e-9)throw new Error(`关键帧时间需在 0–${Number.isFinite(duration)?duration:'动画时长'} 秒内。`);
  const easing=EASING_ALIASES[keyframe.easing??'linear'];
  if(!easing)throw new Error('关键帧缓动类型无效。');
  return{id,path,time,value:normalizeValue(keyframe.value,path),easing};
}

export function normalizeKeyframes(keyframes,{duration=Infinity}={}){
  if(!Array.isArray(keyframes))throw new Error('关键帧列表格式无效。');
  const normalized=keyframes.map(keyframe=>normalizeKeyframe(keyframe,{duration}));
  if(new Set(normalized.map(keyframe=>keyframe.id)).size!==normalized.length)throw new Error('关键帧标识不能重复。');
  // Stable sort keeps file order for simultaneous edits, including path aliases.
  return normalized.sort((a,b)=>a.time-b.time);
}

const trackKey=frame=>formatKeyframePath(parseKeyframePath(frame.path));
const sameTime=(a,b)=>Math.abs(a-b)<1e-9;
export function keyframeAt(frames,path,time){
  const key=formatKeyframePath(parseKeyframePath(path));
  return frames.findLast(frame=>sameTime(frame.time,time)&&trackKey(frame)===key);
}

export function addKeyframe(keyframes,keyframe,{duration=Infinity}={}){
  const current=normalizeKeyframes(keyframes,{duration}),next=normalizeKeyframe({...keyframe,id:keyframe?.id??createId()},{duration});
  const existing=keyframeAt(current,next.path,next.time);
  if(existing){
    existing.value=next.value;
    existing.easing=next.easing;
    return current;
  }
  if(current.some(item=>item.id===next.id))throw new Error('关键帧标识不能重复。');
  return normalizeKeyframes([...current,next],{duration});
}

export function removeKeyframe(keyframes,id,{duration=Infinity}={}){
  const current=normalizeKeyframes(keyframes,{duration}),index=current.findIndex(item=>item.id===id);
  if(index<0)throw new Error('未找到该关键帧。');
  return current.filter((_,itemIndex)=>itemIndex!==index);
}

export function moveKeyframe(keyframes,id,time,{duration=Infinity}={}){
  const current=normalizeKeyframes(keyframes,{duration}),index=current.findIndex(item=>item.id===id);
  if(index<0)throw new Error('未找到该关键帧。');
  const nextTime=finite(time,'关键帧时间');
  const occupied=keyframeAt(current,current[index].path,nextTime);
  if(occupied&&occupied.id!==id)return current;
  current[index]={...current[index],time:nextTime};
  return normalizeKeyframes(current,{duration});
}

export function copyKeyframe(keyframes,id,{newId=createId('kf-copy'),timeOffset=.1,time}={},options={}){
  const duration=options.duration??Infinity,current=normalizeKeyframes(keyframes,{duration}),source=current.find(item=>item.id===id);
  if(!source)throw new Error('未找到要复制的关键帧。');
  let nextTime=time;
  if(nextTime==null){
    const step=finite(timeOffset,'关键帧时间偏移');
    if(!step)throw new Error('复制偏移不能为零。');
    // Prefer the requested direction, then search backwards at the boundary.
    for(const direction of [1,-1]){
      for(let n=1;n<=current.length+1;n++){
        const candidate=source.time+direction*n*step;
        if(candidate<0||candidate>duration)break;
        if(!current.some(frame=>sameTime(frame.time,candidate))){
          nextTime=candidate;
          break;
        }
      }
      if(nextTime!=null)break;
    }
  }
  if(nextTime==null||current.some(frame=>sameTime(frame.time,Number(nextTime))))throw new Error('没有可用的复制位置。');
  return addKeyframe(current,{...source,id:newId,time:nextTime},{duration});
}

function interpolateValue(from,to,t){
  if(typeof from==='number'&&typeof to==='number')return from+(to-from)*t;
  if(from&&to&&typeof from==='object'&&typeof to==='object'&&!Array.isArray(from)&&!Array.isArray(to)){
    const keys=new Set([...Object.keys(from),...Object.keys(to)]),result={};
    for(const key of keys)result[key]=typeof from[key]==='number'&&typeof to[key]==='number'?from[key]+(to[key]-from[key])*t:clone(t<1?from[key]:to[key]);
    return result;
  }
  return clone(t<1?from:to);
}

// Interpolating an integer design field (numberSize, numberWeight, …) between
// two integer keyframes can land on a fractional value. Those values are valid
// at runtime as snapped samples, but validateDesign rejects fractions, so every
// evaluated frame must snap back to the field's integer domain.
function constrainInterpolatedValue(path,value){
  const parts=parseKeyframePath(path);
  if(parts[0]==='design'&&parts.length===2&&isIntegerDesignField(parts[1])&&typeof value==='number'&&Number.isFinite(value))return Math.round(value);
  return value;
}

export function interpolateKeyframeTrack(track,time,{baseValue}={}){
  const points=normalizeKeyframes(track),at=finite(time,'预览时间');
  if(!points.length)return clone(baseValue);
  const path=points[0].path;
  if(at<points[0].time && ['leftText','rightText'].includes(parseKeyframePath(path).at(-1)))return clone(baseValue);
  if(at<points[0].time)return constrainInterpolatedValue(path,clone(baseValue===undefined?points[0].value:baseValue));
  if(at>=points.at(-1).time)return constrainInterpolatedValue(path,clone(points.at(-1).value));
  let rightIndex=points.findIndex(point=>point.time>at);
  if(rightIndex<0)return constrainInterpolatedValue(path,clone(points.at(-1).value));
  const left=points[rightIndex-1],right=points[rightIndex];
  if(right.time===left.time)return constrainInterpolatedValue(path,clone(right.value));
  const progress=easingValue(right.easing,(at-left.time)/(right.time-left.time));
  return constrainInterpolatedValue(path,interpolateValue(left.value,right.value,progress));
}

function readProjectPath(project,parts){
  let current=project;
  for(let index=0;index<parts.length;index++){
    if((parts[0]==='options'||parts[0]==='layers')&&index===1&&Array.isArray(current))current=current.find(item=>item?.id===parts[index]);
    else current=current?.[parts[index]];
    if(current===undefined)return undefined;
  }
  return current;
}

function setNested(target,parts,value){
  let current=target;
  for(let index=0;index<parts.length-1;index++)current=current[parts[index]]??=(Object.create(null));
  current[parts.at(-1)]=clone(value);
}

function setProjectPath(project,parts,value){
  let current=project;
  for(let index=0;index<parts.length-1;index++){
    if((parts[0]==='options'||parts[0]==='layers')&&index===1&&Array.isArray(current)){
      const item=current.find(candidate=>candidate?.id===parts[index]);
      if(!item)return false;
      current=item;
    }else current=current[parts[index]]??=(Object.create(null));
  }
  current[parts.at(-1)]=clone(value);return true;
}

function keyframeTracks(keyframes){
  const groups=new Map();
  for(const frame of normalizeKeyframes(keyframes)){
    const parts=parseKeyframePath(frame.path),key=formatKeyframePath(parts);
    if(!groups.has(key))groups.set(key,{parts,track:[]});
    const track=groups.get(key).track;
    if(track.length&&sameTime(track.at(-1).time,frame.time))track.pop();
    track.push(frame);
  }
  return groups.values();
}

export function evaluateKeyframes(keyframes,time,{base={}}={}){
  const result={};
  for(const {parts,track} of keyframeTracks(keyframes)){
    const baseValue=readProjectPath(base,parts);
    setNested(result,parts,interpolateKeyframeTrack(track,time,{baseValue}));
  }
  return result;
}

export function applyKeyframes(project,keyframes,time){
  const result=clone(project);
  for(const {parts,track} of keyframeTracks(keyframes)){
    setProjectPath(result,parts,interpolateKeyframeTrack(track,time,{baseValue:readProjectPath(result,parts)}));
  }
  return result;
}
