import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {buildRound2Messages} from './round2-style-reference.mjs';

export const FRIEND_VERSION='friend-v2-frozen-20261116';
export async function loadFriendProfile(root){
  const manifest=JSON.parse(await readFile(path.join(root,'mvp/friend-profile.json'),'utf8'));
  if(manifest.version!==FRIEND_VERSION)throw new Error('朋友配置版本不一致');
  for(const file of manifest.files){
    const digest=createHash('sha256').update(await readFile(path.join(root,file.path))).digest('hex');
    if(digest!==file.sha256)throw new Error(`朋友配置已变更，请显式更新版本：${file.path}`);
  }
  return {manifest,guide:await readFile(path.join(root,'mvp/style-guide-v2.md'),'utf8')};
}

export function buildFriendMessages(corpus,retrieval,history,reference,profile){
  const messages=buildRound2Messages(corpus,history,reference,profile.guide);
  const web=retrieval.web||{status:'not_requested',queries:[],sources:[]};
  if(retrieval.paragraphs.length||web.status!=='not_requested'){
    messages.splice(messages.length-history.length,0,{role:'system',content:
      `<application_fact_data>\n${JSON.stringify({
        local_article:{title:corpus.metadata.title,date:corpus.metadata.published_at_display,
          source_status:corpus.metadata.source_status_label,paragraphs:retrieval.paragraphs},
        public_web:web,
        note:'这部分才是事实参考；上面的风格片段不能作事实证据。按原有规则回查文章/网页编号；没有证据时仍可正常闲聊。',
      })}\n</application_fact_data>`});
  }
  return messages;
}
