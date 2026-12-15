import { createHash } from "node:crypto";
import { escapeMarkup, withFormulas } from "../shared/assistant-artifact.mjs";

const css = `
:root{color-scheme:light;--text:#142f33;--muted:#526c72;--line:#d7e4e0;--accent:#006953;--mint:#e7f6ef;--dark:#073f3b;--red:#a4352e;font:16px/1.5 "Segoe UI",system-ui,sans-serif}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;color:var(--text);background:#f1f6f4;overflow-wrap:anywhere}
main{width:min(1080px,94%);margin:clamp(16px,5vh,52px) auto}
header,section,aside{border-radius:20px}
header{background:var(--dark);padding:clamp(23px,4vw,40px);color:white;position:relative;overflow:hidden}
header:after{content:"";position:absolute;inset:0 0 0 auto;width:42%;pointer-events:none;background:repeating-radial-gradient(ellipse at 92% 120%,transparent 0 11px,#70d8bd38 12px 13px,transparent 14px 21px);mask-image:linear-gradient(to right,transparent,#000)}
header>*{position:relative;z-index:1}
h1,h2,h3,p{margin:0}
h1{font-size:clamp(1.55rem,3vw,2.4rem);line-height:1.16;letter-spacing:-.03em;max-width:92%;text-wrap:balance}
header p{margin:12px 0 20px;color:#c5e8dc;font-variant-numeric:tabular-nums}
progress{display:block;width:100%;height:7px;appearance:none;border:0;border-radius:20px;overflow:hidden;background:#32645f;accent-color:#74e6bd}
progress::-webkit-progress-bar{background:#32645f}
progress::-webkit-progress-value{background:#74e6bd;border-radius:20px}
progress::-moz-progress-bar{background:#74e6bd}
#layout{display:grid;grid-template-columns:minmax(0,1fr) 260px;gap:22px;align-items:start;margin-top:22px}
section,aside{background:white;border:1px solid var(--line);box-shadow:0 5px 16px #17382c06;min-width:0}
section{padding:clamp(20px,3vw,36px)}
aside{padding:22px}
h2{font-size:clamp(1.25rem,2.1vw,1.58rem);line-height:1.33;letter-spacing:-.018em;text-wrap:pretty}
h2:focus{outline:none}
h3{font-size:1.12rem}
.meta,.actions,.legend,.badges{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.meta{color:var(--accent);font-weight:650;font-size:.92rem;margin-bottom:16px}
.meta span:last-child{padding:4px 11px;background:var(--mint);border-radius:18px}
.hint,.group,.legend,footer,.intro{color:var(--muted);font-size:.93rem}
.group{margin:0 0 10px;font-weight:600}
.intro{margin:0 0 16px}
.hint{margin:10px 0 20px}
textarea{font:inherit;width:100%;padding:14px;resize:vertical;border-radius:12px;border:1px solid #76938a;color:inherit}
#timer{font-weight:700;font-variant-numeric:tabular-nums}
#review article p:last-of-type{white-space:pre-wrap}
button,input,select{font:inherit;accent-color:var(--accent)}
button,select{min-height:44px;background:white;color:var(--text);border:1px solid var(--line);border-radius:11px;padding:10px 18px;font-weight:600;cursor:pointer}
button:disabled{opacity:.42;cursor:default}
button:not(:disabled):hover,.choice:hover,select:hover{border-color:var(--accent);background:#f2fbf6}
:focus-visible,.choice:has(input:focus-visible){outline:3px solid #228574;outline-offset:3px}
.primary{color:white;background:var(--accent);border-color:var(--accent);min-width:134px}
.primary:not(:disabled):hover{background:var(--dark)}
.choice,.pair{border:1.5px solid var(--line);border-radius:13px;display:flex;align-items:center;gap:14px;padding:14px 16px;margin:10px 0;cursor:pointer;min-height:62px}
.choice:has(input:checked),.pair:has(select:valid){border-color:var(--accent);background:var(--mint);box-shadow:inset 0 0 0 .5px var(--accent)}
.letter{flex:none;display:grid;place-items:center;width:34px;height:34px;background:#eff4f2;border-radius:9px;font-weight:650;color:#385751}
.choice:has(input:checked) .letter,.pair:has(select:valid) .letter{color:white;background:var(--accent)}
.choice input{margin:0 0 0 auto;min-width:20px;width:20px;height:20px;cursor:pointer}
.pair span:nth-child(2){flex:1}
select{max-width:45%;padding:8px;font-size:.94rem}
.actions{margin-top:24px;padding-top:20px;border-top:1px solid var(--line)}
#notice{color:var(--red);font-weight:600;margin-top:14px}
#numbers{display:grid;grid-template-columns:repeat(auto-fill,minmax(36px,1fr));gap:8px;margin:18px 0}
#numbers button{padding:0;font-size:.94rem;min-height:38px;aspect-ratio:1;border-radius:10px}
#numbers .done{background:var(--mint);color:var(--accent);border-color:#b3dccb}
#numbers [aria-current=step]{background:var(--accent);color:white;border-color:var(--accent);box-shadow:0 0 0 2px white,0 0 0 4px #aed7c8}
.legend{justify-content:flex-start;font-size:.86rem}
.legend i{width:12px;height:12px;border-radius:4px;background:var(--mint);border:1px solid #8cc4b0}
footer{padding:22px 4px;font-size:.86rem;text-align:center}
.result{display:flex;gap:24px;align-items:center;flex-wrap:wrap;border-bottom:1px solid var(--line);padding-bottom:22px;margin-bottom:22px}
#percent{font-size:2.5rem;color:var(--accent);font-weight:700;letter-spacing:-.04em}
#summary{margin-top:22px}
#summary article{padding:16px 0;border-bottom:1px solid var(--line);break-inside:avoid}
#summary article p{margin:6px 0}
.right{color:var(--accent)}.wrong{color:var(--red)}
math[display=block]{max-width:100%;overflow:auto}
@media(max-width:800px){#layout{grid-template-columns:1fr;gap:14px;margin-top:14px}#numbers{margin:12px 0;grid-template-columns:repeat(auto-fill,minmax(39px,1fr))}aside{padding:18px}main{width:min(96%,660px)}.pair{flex-wrap:wrap}.pair select{max-width:100%;width:100%}.choice,.pair{padding:12px;gap:10px}.actions button{padding:10px 13px;min-width:0}header,section,aside{border-radius:16px}.actions{gap:7px}.meta{margin-bottom:10px}h1{max-width:100%}}
@media(max-width:370px){.actions button{flex:1;padding-inline:7px;font-size:.9rem}.choice,.pair{padding:9px}section{padding:15px}}
@media print{body{background:white}main{margin:0;width:100%}header{background:white;color:var(--text);padding:0 0 14px}header p{color:var(--muted)}header:after,aside,.actions,progress,footer{display:none}#layout{display:block}section{padding:0;border:0;box-shadow:none}}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
`;

// This fixed script never interpolates lesson text, URLs, markup or code supplied by a model.
const script = `
"use strict";
const byId=id=>document.getElementById(id);
const cards=[...document.querySelectorAll("[data-task]")];
const buttons=[...byId("numbers").children];
const total=cards.length;
let current=0,interval,deadline;
const start=byId("start");
function begin(){
  if(!start)return;
  start.hidden=true;
  byId("layout").hidden=false;
  deadline=Date.now()+Number(start.dataset.minutes)*60000;
  function tick(){
    const remaining=Math.ceil((deadline-Date.now())/1000);
    if(remaining<=0){finish(true);return;}
    byId("timer").textContent="Осталось "+Math.floor(remaining/60)+":"+String(remaining%60).padStart(2,"0");
  }
  interval=setInterval(tick,250);
  tick();
  show(0);
}
if(start)start.addEventListener("click",begin);
function selections(card){
  const text=card.querySelector("textarea");
  if(text)return text.value.trim()?[text.value.trim()]:[];
  const selects=[...card.querySelectorAll("select")];
  if(selects.length)return selects.map(node=>node.value===""?-1:Number(node.value));
  return [...card.querySelectorAll("input:checked")].map(node=>Number(node.value));
}
function issue(card){
  const a=selections(card);
  if(!a.length||a.includes(-1))return "Заполните ответ на задание.";
  if(card.dataset.type!=="classification"&&new Set(a).size!==a.length)
    return card.dataset.type==="ordering"?"Укажите каждое место только один раз.":"Каждому пункту нужна отдельная пара.";
  return "";
}
function update(){
  let count=0;
  cards.forEach((card,i)=>{
    const done=!issue(card);
    if(done)count++;
    buttons[i].classList.toggle("done",done);
    buttons[i].setAttribute("aria-label","Задание "+(i+1)+(done?", ответ дан":", нет ответа"));
    if(i===current)buttons[i].setAttribute("aria-current","step");
    else buttons[i].removeAttribute("aria-current");
  });
  byId("progress").value=count;
  byId("stat").textContent="Выполнено "+count+" из "+total;
}
function show(index,focus=true){
  current=index;
  cards.forEach((card,i)=>{card.hidden=i!==index;});
  byId("back").disabled=index===0;
  byId("next").textContent=index===total-1?"Завершить тест":"Далее →";
  byId("notice").textContent="";
  update();
  if(focus){
    cards[index].querySelector("h2").focus({preventScroll:true});
    const top=byId("sheet").getBoundingClientRect().top;
    if(top<0||top>innerHeight*.4)byId("sheet").scrollIntoView({block:"start"});
  }
}
function format(card,a){
  if(!a.length||a.includes(-1))return "Нет полного ответа";
  if(card.dataset.type==="long_text")return a[0];
  const labels="АБВГДЕЖЗИКЛМ";
  const values=[...card.querySelectorAll("label span:nth-child(2)")].map(el=>el.innerText);
  if(card.dataset.type==="ordering")
    return a.map((n,i)=>[n,values[i]]).sort((a,b)=>a[0]-b[0]).map(x=>x[1]).join(" → ");
  if(card.querySelector("select"))return a.map((n,i)=>values[i]+" → "+card.querySelector("select").options[n+1].text.replace(/^[0-9]+[.] /,"")).join(", ");
  return a.map(index=>labels[index]+") "+values[index]).join(", ");
}
function finish(expired=false){
  const skip=cards.findIndex(card=>issue(card));
  if(skip>=0&&!expired){
    show(skip);
    byId("notice").textContent="Задание "+(skip+1)+". "+issue(cards[skip]);
    byId("notice").scrollIntoView({block:"nearest"});
    return;
  }
  clearInterval(interval);
  if(start)byId("timer").textContent="";
  let earned=0, possible=0, correct=0, manual=0;
  byId("review").replaceChildren();
  cards.forEach((card,i)=>{
    const a=selections(card);
    const written=card.dataset.type==="long_text";
    const ok=!written&&JSON.stringify(a)===card.dataset.answer;
    const points=Number(card.dataset.score);
    if(written)manual++;else possible+=points;
    if(ok){earned+=points;correct++;}
    const row=document.createElement("article");
    const status=document.createElement("strong");
    status.className=written?"":ok?"right":"wrong";
    status.textContent=(i+1)+". "+(written?(a.length?"Проверит преподаватель":"Нет ответа"):ok?"Верно":"Ошибка");
    const prompt=document.createElement("p");
    prompt.append(...[...card.querySelector("h2").childNodes].map(n=>n.cloneNode(true)));
    const reply=document.createElement("p");
    reply.textContent="Ваш ответ — "+format(card,a);
    row.append(status,prompt,reply);
    const template=card.querySelector("template");
    if(template)row.append(template.content.cloneNode(true));
    byId("review").append(row);
  });
  const decimal=n=>Number(n.toFixed(2)).toLocaleString("ru-RU");
  byId("percent").textContent=possible?Math.round(earned*100/possible)+"%":"";
  byId("result").textContent=(possible?"Верных ответов — "+correct+" из "+(total-manual)+". Баллы — "+decimal(earned)+" из "+decimal(possible)+".":"")+(manual?" Заданий с ручной проверкой — "+manual+". Передайте результат преподавателю.":"");
  byId("layout").hidden=true;
  byId("summary").hidden=false;
  byId("stat").textContent=expired?"Время вышло. Тест завершён":"Тест завершён";
  byId("resultTitle").focus({preventScroll:true});
  window.scrollTo(0,0);
}
byId("sheet").addEventListener("input",()=>{byId("notice").textContent="";update();});
buttons.forEach((button,i)=>button.addEventListener("click",()=>show(i)));
byId("back").addEventListener("click",()=>show(Math.max(0,current-1)));
byId("next").addEventListener("click",()=>current===total-1?finish():show(current+1));
byId("print").addEventListener("click",()=>window.print());
byId("retry").addEventListener("click",()=>{
  document.querySelectorAll("textarea").forEach(t=>t.value="");
  document.querySelectorAll("input").forEach(i=>i.checked=false);
  document.querySelectorAll("select").forEach(i=>i.selectedIndex=0);
  byId("summary").hidden=true;
  byId("layout").hidden=false;
  byId("review").replaceChildren();
  if(start)begin();else show(0);
  window.scrollTo(0,0);
});
show(0,false);
`;
export function quizHtml(data, formula, showKeys, directions) {
  const render = (value) => withFormulas(value, escapeMarkup, formula);
  const number = (n) => String(n).replace(".", ",");
  const count = data.questions.length;
  const html = data.questions
    .map((q, i) => {
      const ordering = q.type === "ordering";
      const choices =
        q.type === "long_text"
          ? '<textarea rows="7" maxlength="5000" aria-label="Ваш развёрнутый ответ" placeholder="Напишите ответ здесь"></textarea>'
          : q.items
              .map((item, k) => {
                const label =
                  '<span class="letter">' +
                  "АБВГДЕЖЗИКЛМ"[k] +
                  "</span><span>" +
                  render(item) +
                  "</span>";
                if (ordering || q.targets.length) {
                  const targets = ordering
                    ? q.items.map((_, j) => "Место " + (j + 1))
                    : q.targets;
                  const options = targets
                    .map(
                      (value, j) =>
                        '<option value="' +
                        j +
                        '">' +
                        (ordering ? "" : j + 1 + ". ") +
                        escapeMarkup(value) +
                        "</option>",
                    )
                    .join("");
                  return (
                    '<label class="pair">' +
                    label +
                    '<select required><option value="">Выберите…</option>' +
                    options +
                    "</select></label>"
                  );
                }
                return (
                  '<label class="choice">' +
                  label +
                  '<input autocomplete="off" type="' +
                  (q.type === "multiple_choice" ? "checkbox" : "radio") +
                  '" name="q' +
                  i +
                  '" value="' +
                  k +
                  '"></label>'
                );
              })
              .join("");
      const answer = ordering
        ? q.items.map((_, k) => q.answer.indexOf(k))
        : q.answer;
      const correct = q.targets.length
        ? q.items
            .map((item, k) => item + " → " + q.targets[q.answer[k]])
            .join(", ")
        : q.answer.map((index) => q.items[index]).join(ordering ? " → " : ", ");
      return (
        '<article data-task data-type="' +
        q.type +
        '" data-score="' +
        q.score +
        '" data-answer="' +
        JSON.stringify(answer) +
        '"' +
        (i ? " hidden" : "") +
        ">" +
        '<div class="meta"><span>Задание ' +
        (i + 1) +
        " из " +
        count +
        "</span><span>" +
        number(q.score) +
        " б.</span></div>" +
        (q.heading && q.heading !== data.title
          ? '<p class="group">' + render(q.heading) + "</p>"
          : "") +
        (q.instructions
          ? '<p class="intro">' + render(q.instructions) + "</p>"
          : "") +
        '<h2 tabindex="-1" id="task' +
        i +
        '">' +
        render(q.prompt) +
        "</h2>" +
        '<p class="hint">' +
        directions[q.type] +
        '</p><div role="group" aria-labelledby="task' +
        i +
        '">' +
        choices +
        "</div>" +
        (showKeys && q.type !== "long_text"
          ? '<template><p class="right">Верный ответ — ' +
            render(correct) +
            "</p></template>"
          : "") +
        "</article>"
      );
    })
    .join("");
  const timed =
    Number.isInteger(data.minutes) && data.minutes > 0 && data.minutes <= 600;
  const hash = createHash("sha256").update(script).digest("base64");
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escapeMarkup(data.title)}</title><style>${css}</style></head>
<body><main><header><h1>${render(data.title)}</h1><p id="stat" role="status">Выполнено 0 из ${count}</p><progress id="progress" value="0" max="${count}" aria-label="Выполненные задания"></progress>${timed ? `<p id="timer" role="timer">Время на работу — ${data.minutes} мин.</p><button id="start" data-minutes="${data.minutes}">Начать тест</button>` : ""}</header>
<noscript>Для прохождения теста откройте файл в браузере с включённым JavaScript.</noscript>
<div id="layout"${timed ? " hidden" : ""}><section id="sheet" aria-label="Задание">${html}
<p id="notice" role="alert"></p><div class="actions"><button id="back">← Назад</button><button class="primary" id="next">Далее →</button></div></section>
<aside aria-label="Навигация по заданиям"><h3>Задания</h3><nav id="numbers">${data.questions.map((_, i) => "<button>" + (i + 1) + "</button>").join("")}</nav>
<div class="legend"><i></i>Ответ дан</div></aside></div>
<section id="summary" hidden><div class="result"><div id="percent"></div><div><h2 tabindex="-1" id="resultTitle">Результат теста</h2><p id="result"></p></div></div>
<h3>Разбор ответов</h3><div id="review"></div>
<div class="actions"><button id="print">Распечатать результат</button><button id="retry" class="primary">Пройти ещё раз</button></div>
</section>
<footer>Ответы остаются в этом окне. Результат можно распечатать после завершения теста.</footer>
</main><script>${script}</script></body></html>`;
}
