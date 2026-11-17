import {buildRound1Messages} from './round1-style-reference.mjs';
export const REFERENCE_VERSION_V2='friend-style-context-v2';
export function buildRound2Messages(corpus,history,reference,guide){
  const messages=buildRound1Messages(corpus,history,reference);
  const styleIndex=messages.findIndex(m=>m.content.startsWith('<editorial_style_guide'));
  messages[styleIndex]={role:'system',content:`<editorial_style_guide version="editorial-style-v2">\n${guide}\n</editorial_style_guide>`};
  const index=messages.findIndex(m=>m.content.startsWith('<application_reference_data'));
  const referenceData={purpose:'以用户指定十图配文作为主要写作气质参考，回应用户自己的生活，不讲解材料。',
    usage:'常驻锚点参考偏爱与细腻触感、笃定的自嘲、口语转折；情境参考按本轮用户话语检索。不照搬人名、原句、修辞组合或人物经历，不将图片作者认定为已核实许飞，不提起来源或引用编号。素材里的我不是让你给自己增添真实亲历。不要用自己的写作经历盖过用户。',
    style_anchors:reference.style_anchors,context_style_references:reference.style_references,factual_references:[]};
  messages[index]={role:'system',content:`<application_reference_data version="${REFERENCE_VERSION_V2}">\n${JSON.stringify(referenceData)}\n</application_reference_data>`};
  return messages;
}
