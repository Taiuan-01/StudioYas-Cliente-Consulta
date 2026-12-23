import { icon, hydrateIcons, money, escapeHTML as esc, api, dateLabel, todayISO } from '/shared.js';
import { calendar } from '/calendar.js';
hydrateIcons();
let services = [], category = 'Serviços', selected = '', step = 1, date = '', time = '', requestId = 0;
const grid = document.querySelector('#service-grid');
const dialog = document.querySelector('#booking-dialog');
const content = document.querySelector('#booking-content');
const service = () => services.find(s=>s.id===selected);
const statusNames={confirmado:'Confirmado',concluido:'Concluído',cancelado:'Cancelado'};
function renderCards() {
  grid.innerHTML = services.filter(s=>s.category===category).map(s=>
    '<article class="service-card"><div class="service-icon">'+icon(s.icon)+'</div>'+
    '<h3>'+esc(s.name)+'</h3><p>'+esc(s.description)+'</p>'+
    '<div class="card-bottom"><strong>'+money(s.price)+'</strong><button class="card-action" data-service="'+s.id+'" aria-label="Agendar '+esc(s.name)+'">'+icon('arrow')+'</button></div></article>'
  ).join('');
  grid.querySelectorAll('[data-service]').forEach(b=>b.addEventListener('click',()=>openBooking(b.dataset.service)));
}
document.querySelectorAll('[data-category]').forEach(b=>b.addEventListener('click',()=>{
  category=b.dataset.category;
  document.querySelectorAll('[data-category]').forEach(x=>x.setAttribute('aria-selected',String(x===b)));
  renderCards();
}));
function openBooking(id='') {
  selected=id || ''; step=id ? 2 : 1; date=todayISO(); time='';
  renderBooking(); dialog.showModal();
}
document.querySelectorAll('[data-book]').forEach(b=>b.addEventListener('click',()=>openBooking()));
function showClientLogin(error='') {
  content.innerHTML='<h2>Acesse seus agendamentos</h2><p class="muted">Use o nome e o telefone informados ao agendar.</p>'+
    '<form id="client-login-form"><label class="field">Nome completo *<input name="name" autocomplete="name" required minlength="2" maxlength="100"></label>'+
    '<label class="field">Telefone / WhatsApp com DDD *<input name="phone" type="tel" autocomplete="tel" required minlength="10" maxlength="25" placeholder="(11) 99999-9999"></label>'+
    '<p class="form-error" role="alert">'+esc(error)+'</p><div class="dialog-actions"><button class="solid-btn" type="submit">Entrar</button><button class="text-btn" type="button" id="close-history">Fechar</button></div></form>';
  content.querySelector('#close-history').onclick=()=>dialog.close();
  content.querySelector('#client-login-form').onsubmit=async e=>{
    e.preventDefault();
    const form=e.currentTarget, button=form.querySelector('[type=submit]'), errorArea=form.querySelector('.form-error');
    button.disabled=true; errorArea.textContent='';
    try {
      await api('/api/client/login',Object.fromEntries(new FormData(form)));
      await showClientBookings();
    } catch(err) {
      errorArea.textContent=err.message; button.disabled=false;
    }
  };
  if(!dialog.open) dialog.showModal();
}
async function showClientBookings() {
  content.innerHTML='<h2>Meus agendamentos</h2><p class="muted">Consultando seus horários…</p>';
  if(!dialog.open) dialog.showModal();
  try {
    const result=await api('/api/client/bookings');
    content.innerHTML='<h2>Meus agendamentos</h2><p class="muted">Somente os horários feitos com seu nome e telefone aparecem aqui.</p>'+
      (result.appointments.length?'<div class="choose-list">'+result.appointments.map(a=>{
        const serviceName=services.find(s=>s.id===a.service)?.name || a.service;
        return '<div class="choose-row"><span>'+esc(serviceName)+'<small>'+esc(dateLabel(a.date))+' às '+esc(a.time)+'</small></span><span class="status '+a.status+'">'+statusNames[a.status]+'</span></div>';
      }).join('')+'</div>':'<p class="muted">Nenhum agendamento encontrado.</p>')+
      '<div class="dialog-actions"><button class="solid-btn" id="client-logout">Sair</button><button class="text-btn" id="close-history">Fechar</button></div>';
    content.querySelector('#close-history').onclick=()=>dialog.close();
    content.querySelector('#client-logout').onclick=async()=>{
      try { await api('/api/client/logout',{}); showClientLogin(); }
      catch(err) { showClientLogin(err.message); }
    };
  } catch(err) {
    if(err.status===401) {
      showClientLogin();
      return;
    }
    content.innerHTML='<h2>Meus agendamentos</h2><p class="form-error" role="alert">'+esc(err.message)+'</p>'+
      '<div class="dialog-actions"><button class="solid-btn" id="close-history">Fechar</button></div>';
    content.querySelector('#close-history')?.addEventListener('click',()=>dialog.close());
  }
}
document.querySelector('#my-bookings').addEventListener('click',showClientBookings);
document.querySelector('#close-booking').addEventListener('click',()=>dialog.close());
dialog.addEventListener('click',e=>{if(e.target===dialog) dialog.close();});
function progress() {
  return '<div class="progress"><span class="'+(step>=1?'current':'')+'">1 · Serviço</span><span class="'+(step>=2?'current':'')+'">2 · Horário</span><span class="'+(step>=3?'current':'')+'">3 · Dados</span></div>';
}
async function drawBookingCalendar() {
  const root=content.querySelector('#booking-calendar');
  if(!root) return;
  try {
    const result=await api('/api/dates');
    if(!root.isConnected) return;
    calendar(root,{value:date,blocked:result.blocked||[],onChange:d=>{date=d;time='';loadTimes();}});
  } catch(err) {
    if(root.isConnected) root.textContent=err.message;
  }
}
function renderBooking() {
  if (step===1) {
    content.innerHTML=progress()+'<h2>Escolha o serviço</h2><p class="muted">Selecione o cuidado que deseja agendar.</p>'+
      '<div class="choose-list">'+services.map(s=>'<button class="choose-row" data-choose="'+s.id+'"><span>'+esc(s.name)+' <small>'+esc(s.category)+'</small></span><strong>'+money(s.price)+'</strong></button>').join('')+'</div>';
    content.querySelectorAll('[data-choose]').forEach(b=>b.onclick=()=>{selected=b.dataset.choose;step=2;time='';renderBooking();});
  } else if (step===2) {
    const s=service();
    if(!date) date=todayISO();
    content.innerHTML=progress()+'<h2>Escolha o horário</h2><p class="muted">'+esc(s.name)+' · '+money(s.price)+'</p>'+
      '<div class="field">Data<div id="booking-calendar"></div></div>'+
      '<div class="field">Horários disponíveis<div class="time-grid" id="times"></div></div>'+
      '<div class="dialog-actions"><button class="text-btn" id="back">Voltar</button><button class="solid-btn" id="next" disabled>Continuar '+icon('arrow')+'</button></div>';
    content.querySelector('#back').onclick=()=>{step=1;renderBooking();};
    content.querySelector('#next').onclick=()=>{if(time){step=3;renderBooking();}};
    drawBookingCalendar();
    loadTimes();
  } else if (step===3) {
    const s=service();
    content.innerHTML=progress()+'<h2>Confirme seus dados</h2><p class="muted">'+esc(s.name)+' · '+dateLabel(date)+' às '+time+' · '+money(s.price)+'</p>'+
      '<form id="contact-form"><label class="field">Nome para contato *<input name="name" autocomplete="name" required minlength="2" maxlength="100" placeholder="Nome completo"></label>'+
      '<label class="field">Telefone / WhatsApp com DDD *<input name="phone" type="tel" autocomplete="tel" required minlength="10" maxlength="25" placeholder="(11) 99999-9999"></label>'+
      '<label class="field">Observações (opcional)<textarea name="notes" maxlength="500" rows="3" placeholder="Algo que devemos saber?"></textarea></label>'+
      '<p class="form-error" role="alert"></p><div class="dialog-actions"><button type="button" class="text-btn" id="back">Voltar</button><button class="solid-btn" type="submit">Confirmar agendamento</button></div></form>';
    content.querySelector('#back').onclick=()=>{step=2;renderBooking();};
    content.querySelector('form').onsubmit=async e=>{
      e.preventDefault();
      const form=e.currentTarget, btn=form.querySelector('[type=submit]'), data=Object.fromEntries(new FormData(form));
      btn.disabled=true;
      try {
        await api('/api/book',{...data,service:selected,date,time});
        step=4;
        content.innerHTML='<div class="success-mark">'+icon('check')+'</div><h2>Horário agendado!</h2><p class="muted">Seu agendamento de '+esc(s.name)+' para '+dateLabel(date)+' às '+time+' foi registrado.</p><button class="solid-btn" id="done">Concluir</button>';
        content.querySelector('#done').onclick=()=>dialog.close();
      } catch(err) {
        form.querySelector('.form-error').textContent=err.message; btn.disabled=false;
      }
    };
  }
}
async function loadTimes() {
  const id=++requestId, area=content.querySelector('#times'), next=content.querySelector('#next');
  next.disabled=true; area.textContent='Consultando horários…';
  if (!date) {area.textContent='Selecione uma data.';return;}
  try {
    const result=await api('/api/availability?service='+encodeURIComponent(selected)+'&date='+encodeURIComponent(date));
    if (id!==requestId || !area.isConnected) return;
    if (!result.times.includes(time)) time='';
    area.innerHTML=result.times.length ? result.times.map(t=>'<button type="button" class="time-btn '+(t===time?'selected':'')+'" data-time="'+t+'">'+t+'</button>').join('') : '<span class="muted">Sem horários nesta data. Escolha outro dia.</span>';
    next.disabled=!time;
    area.querySelectorAll('[data-time]').forEach(b=>b.onclick=()=>{
      time=b.dataset.time; area.querySelectorAll('button').forEach(x=>x.classList.toggle('selected',x===b)); next.disabled=false;
    });
  } catch(err) { if(area.isConnected) area.textContent=err.message; }
}
try { ({services}=await api('/api/services')); renderCards(); }
catch(err) { grid.textContent=err.message; }
