export type Page='chat'|'memory'|'settings';
export type Phase='loading'|'ready'|'error';
export interface AuthInfo {kind:'guest'|'account';user_id:string;username?:string|null;id?:string}
export interface Conversation {
  id:string; title:string; use_materials:boolean; allow_web:boolean;
  created_at:string; updated_at:string; legacy_import_id?:string|null;
}
export interface Paragraph {id:string; text:string; ordinal:number}
export interface WebSource {id:string; url:string; title:string; text:string; source_label?:string; evidence_kind?:string}
export interface Retrieval {paragraphs?:Paragraph[];web?:{status:string;sources:WebSource[]};style?:{version:string}}
export interface Stats {model?:string;total_ms?:number;finish_reason?:string;request_id?:string;cited_ids?:string[];invalid_ids?:string[];saved?:boolean}
export interface MessageRow {
  id:string;client_message_id?:string|null;role:'user'|'assistant';content:string;created_at:string;
  meta?:{stats?:Stats;retrieval?:Retrieval;original_time?:string|null;imported?:boolean};
}
export interface Message {
  id:string;clientId?:string|null;role:'user'|'assistant';text:string;createdAt:string;
  originalTime?:string|null;stats?:Stats;retrieval?:Retrieval;pending?:boolean;
}
export interface MessagePage {messages:MessageRow[];conversation:Conversation;older_cursor:string|null;generation:{id:string;status:string}|null}
export interface Memory {id:string;content:string;source_message_id:string;conversation_id:string;revision:number;updated_at:string}
export interface Memories {enabled:boolean;items:Memory[]}
export interface Source {id:string;conversation_id:string;role:'user'|'assistant';content:string;created_at:string}
export interface LegacySession {id:string;messages:Array<{role:string;text:string;stats?:unknown}>;useMaterials?:boolean;allowWeb?:boolean}
export interface Preferences {active?:string;drafts:Record<string,string>;outbox:Record<string,{clientId:string;content:string}>;scrolls?:Record<string,number>}
