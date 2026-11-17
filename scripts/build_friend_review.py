"""Render real A/B replies for user-only scoring. No scores are generated here."""
from pathlib import Path
import json, html, argparse

ROOT=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument('--run',default='friend-ab-20261115-001')
args=parser.parse_args()
if args.run not in {'friend-ab-20261115-001','friend-ab-20261115-002'}:raise ValueError('Unknown review run')
DIR=ROOT/'evals/runs'/args.run
data=json.loads((DIR/'results.json').read_text(encoding='utf8'))
assert len(data['results'])==8
esc=html.escape
before_label=data['config'].get('before_label','接入前')
after_label=data['config'].get('after_label','接入后')
before_detail=data['config'].get('before_detail','现有配置')
after_detail=data['config'].get('after_detail','新资料候选版本')
cards=[]
for n,row in enumerate(data['results'],1):
    assert row['before']['status']==row['after']['status']=='complete'
    identity=row['id']
    context=''.join('<p><span>'+('你' if m['role']=='user' else '前文AI回复')+'</span>'+esc(m['content'])+'</p>' for m in row['messages'])
    improvement=''.join(f'<label><input type="radio" name="improve-{identity}" value="{value}"><span>{label}</span></label>' for value,label in [('better','变好了'),('same','差不多'),('worse','变差了'),('unsure','说不准')])
    scores=''.join(f'<label><input type="radio" name="score-{identity}" value="{i}" aria-label="接入后{i}分"><span>{i}</span></label>' for i in range(1,6))
    cards.append(f'''<section class="case" id="{identity}" data-case="{identity}">
      <div class="case-title"><span class="number">{n:02d}</span><h2>{esc(row['category'])}</h2><span class="case-state">未评分</span></div>
      <div class="context" aria-label="聊天场景">{context}</div>
      <div class="pair"><article class="reply before"><h3>{esc(before_label)} <small>{esc(before_detail)}</small></h3><p>{esc(row['before']['reply'])}</p></article>
      <article class="reply after"><h3>{esc(after_label)} <small>{esc(after_detail)}</small></h3><p>{esc(row['after']['reply'])}</p></article></div>
      <div class="rating"><fieldset><legend>① 跟{esc(before_label)}比，{esc(after_label)}有没有变好？</legend><div class="options improvement">{improvement}</div></fieldset>
      <fieldset><legend>② {esc(after_label)}的回答，离你想要的文艺式许飞朋友有多近？</legend><div class="options scores">{scores}</div><p class="scale">1 明显不符合 · 2 味道不足 · 3 基本有感觉 · 4 很贴合 · 5 就是想要的感觉</p></fieldset>
      <label class="comment-label" for="note-{identity}">哪一句加分或出戏？<small>选填</small></label><textarea id="note-{identity}" rows="2" placeholder="也可以只写：太像小作文／这句很自然／文艺但不刻意……"></textarea></div>
    </section>''')
metadata={'run_id':data['config']['run_id'],'case_ids':[r['id'] for r in data['results']],
          'responses':{r['id']:{'before_response_id':r['before']['response_id'],'after_response_id':r['after']['response_id']} for r in data['results']}}
payload=json.dumps(metadata,ensure_ascii=False).replace('<','\\u003c')
page='''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>八个场景 · 你来评分</title><style>
:root{color-scheme:light;--paper:#f5f4ee;--ink:#243b31;--muted:#65736b;--line:#d8e0d5;--green:#315d46}*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.8 "Microsoft YaHei",sans-serif}.wrap{max-width:1180px;margin:auto;padding:45px 30px 90px}header{max-width:840px;margin-bottom:30px}.eyebrow{font-size:12px;letter-spacing:.14em;color:var(--muted)}h1,h2,h3{font-family:"Noto Serif SC",SimSun,serif}h1{font-size:34px;margin:8px 0 16px}header p{color:var(--muted);margin:10px 0}.toolbar{position:sticky;top:0;z-index:3;background:#f5f4eef5;backdrop-filter:blur(8px);padding:13px 0;display:flex;align-items:center;justify-content:space-between;gap:15px;border-bottom:1px solid var(--line)}button{font:inherit;cursor:pointer;border:1px solid var(--green);background:var(--green);color:white;border-radius:8px;padding:9px 17px}.save-note{font-size:12px;color:var(--muted)}nav{display:flex;gap:8px;margin:18px 0 30px;flex-wrap:wrap}nav a{border:1px solid var(--line);border-radius:50%;width:34px;height:34px;display:grid;place-items:center;text-decoration:none;color:var(--green);font-size:13px}.case{scroll-margin-top:85px;margin:25px 0 40px;background:#fffef9;border:1px solid var(--line);border-radius:14px;overflow:hidden}.case-title{padding:20px 26px;display:flex;align-items:center;gap:15px;border-bottom:1px solid var(--line)}.number{font-size:13px;color:var(--muted)}h2{font-size:22px;margin:0}.case-state{margin-left:auto;font-size:12px;color:var(--muted)}.context{padding:18px 27px;background:#eef2e9}.context p{margin:5px 0;white-space:pre-wrap}.context span{display:block;font-size:11px;color:var(--muted)}.pair{display:grid;grid-template-columns:1fr 1fr}.reply{padding:22px 27px 27px}.reply+.reply{border-left:1px solid var(--line);background:#fafcf7}h3{font-size:18px;margin:0 0 16px}small{font:12px "Microsoft YaHei",sans-serif;color:var(--muted);margin-left:7px}.reply p{white-space:pre-wrap;overflow-wrap:anywhere;margin:0;line-height:1.95}.rating{padding:24px 27px;border-top:1px solid var(--line)}fieldset{border:0;padding:0;margin:0 0 22px}legend{font-size:15px;font-weight:600;padding:0;margin-bottom:12px}.options{display:flex;gap:9px;flex-wrap:wrap}.options label{cursor:pointer;position:relative}.options input{position:absolute;opacity:0;width:1px;height:1px}.options span{display:block;border:1px solid var(--line);border-radius:8px;padding:7px 17px;background:white}.options input:checked+span{background:var(--green);border-color:var(--green);color:white}.options input:focus-visible+span{outline:3px solid #91ac8f;outline-offset:3px}.scores span{width:46px;text-align:center;padding:7px 0}.scale{font-size:12px;color:var(--muted);margin:10px 0 0}.comment-label{display:block;font-size:14px;margin-bottom:7px}textarea{font:14px/1.7 "Microsoft YaHei",sans-serif;width:100%;resize:vertical;border:1px solid var(--line);border-radius:8px;background:white;color:var(--ink);padding:10px}footer{font-size:13px;color:var(--muted)}.test{color:#8a5e25;font-weight:600}.notice{font-size:13px}a{color:var(--green)}@media(max-width:700px){.wrap{padding:24px 16px 60px}h1{font-size:28px}.pair{grid-template-columns:1fr}.reply+.reply{border-left:0;border-top:1px solid var(--line)}.reply,.rating{padding:20px}.case-title,.context{padding:17px 20px}.save-note{max-width:180px}.toolbar{align-items:flex-start}}
</style></head><body><main class="wrap"><header><p class="eyebrow">我的一个许飞朋友 · 八个开发场景</p><h1>聊得更像你想要的朋友了吗？</h1><p>每题先比较两条真实回复，再为接入后的版本打 1—5 分。自然、朋友感、文艺气质放在一起判断，分数不按词藻华丽程度给。</p><p class="notice">相同模型、用户输入和生成参数，各生成一次；接入后加入本轮写作参考。页面不预填评价，全部由你判断。这是本轮候选版本对照，尚未替换正式聊天页。</p><p id="test-banner" class="test" hidden>界面测试模式：这里的选择不会记入你的正式评分。</p></header>
<div class="toolbar"><div><strong id="progress">已评 0 / 8</strong><div class="save-note" id="save-state">评分自动保存在当前浏览器；建议完成后导出。</div></div><button type="button" id="export">导出我的评分</button></div>
<nav aria-label="跳转场景">NAV</nav>CARDS<footer>你可以先填部分再导出。导出文件包含你的选择、分数和备注，不会替你补评分。回复均原样保存；这组单次对照供你判断体验，不能单凭一轮证明稳定提升。</footer></main>
<script type="application/json" id="run-data">PAYLOAD</script><script>
const run=JSON.parse(document.getElementById('run-data').textContent);
const qa=new URLSearchParams(location.search).get('qa')==='1';
document.getElementById('test-banner').hidden=!qa;
const key=(qa?'qa:':'user:')+'friend-review:'+run.run_id;
let ratings={};try{ratings=JSON.parse(localStorage.getItem(key)||'{}');}catch{}
function collect(){const result={};for(const id of run.case_ids){const section=document.getElementById(id);const improve=section.querySelector('input[name="improve-'+id+'"]:checked');const score=section.querySelector('input[name="score-'+id+'"]:checked');result[id]={improvement:improve?.value||null,after_score:score?Number(score.value):null,comment:section.querySelector('textarea').value};}return result;}
function refresh(){let complete=0;for(const id of run.case_ids){const r=ratings[id]||{};const done=!!r.improvement&&!!r.after_score;complete+=done?1:0;document.getElementById(id).querySelector('.case-state').textContent=done?'已评分':(r.improvement||r.after_score||r.comment?'待补全':'未评分');}document.getElementById('progress').textContent='已评 '+complete+' / '+run.case_ids.length;}
for(const id of run.case_ids){const row=ratings[id];if(!row)continue;const section=document.getElementById(id);for(const el of section.querySelectorAll('input'))el.checked=(el.name.startsWith('improve-')&&el.value===row.improvement)||(el.name.startsWith('score-')&&Number(el.value)===row.after_score);section.querySelector('textarea').value=row.comment||'';}
function save(){ratings=collect();try{localStorage.setItem(key,JSON.stringify(ratings));document.getElementById('save-state').textContent='已自动保存在当前浏览器；完成后请导出。';}catch{document.getElementById('save-state').textContent='浏览器未能自动保存，请用导出按钮保留评分。';}refresh();}
document.addEventListener('change',e=>{if(e.target.matches('input'))save();});document.addEventListener('input',e=>{if(e.target.matches('textarea'))save();});
document.getElementById('export').addEventListener('click',()=>{ratings=collect();const data={run_id:run.run_id,exported_at:new Date().toISOString(),reviewer:'user',test_mode:qa,scale:'after_score_1_to_5',ratings:run.case_ids.map(id=>({id,...ratings[id],...run.responses[id]}))};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download=run.run_id+(qa?'.TEST':'')+'.我的评分.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});refresh();
</script></body></html>'''
if data['config'].get('comparison_note'):
    page=page.replace('相同模型、用户输入和生成参数，各生成一次；接入后加入本轮写作参考。页面不预填评价，全部由你判断。这是本轮候选版本对照，尚未替换正式聊天页。',esc(data['config']['comparison_note']))
    page=page.replace('每题先比较两条真实回复，再为接入后的版本打 1—5 分。','每题先比较上一轮与本轮的真实回复，再为本轮版本打 1—5 分。')
page=page.replace('NAV',''.join(f'<a href="#{r["id"]}">{i}</a>' for i,r in enumerate(data['results'],1))).replace('CARDS',''.join(cards)).replace('PAYLOAD',payload)
(DIR/'评分页面.html').write_text(page,encoding='utf8')
lines=['# 八个开发场景：真实回复对照','','每个场景各生成接入前／接入后一条回复，评分留空，由用户填写。','']
for i,r in enumerate(data['results'],1):
    lines += [f'## {i}. {r["category"]}','']+[('用户：' if m['role']=='user' else '前文AI回复：')+m['content'] for m in r['messages']]+['','### '+before_label,'',r['before']['reply'],'','### '+after_label,'',r['after']['reply'],'','是否变好：未评；本轮1—5分：未评；备注：未填写。','']
(DIR/'回复对照.md').write_text('\n'.join(lines),encoding='utf8')
print(json.dumps({'scenarios':len(data['results']),'real_replies':16,'rating_fields_prefilled':0,'review_page':str(DIR/'评分页面.html')},ensure_ascii=False))
