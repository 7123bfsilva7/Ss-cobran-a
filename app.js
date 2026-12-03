const cfg=window.SS_CONFIG||{};const ready=cfg.SUPABASE_URL&&cfg.SUPABASE_ANON_KEY&&!cfg.SUPABASE_URL.includes("SEU-PROJETO");const db=ready?window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY):null;
const $=id=>document.getElementById(id);let currentUser=null;let records=[];
const brl=n=>Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const dateBR=s=>new Date(s+'T12:00:00').toLocaleDateString('pt-BR');
function monthDate(start,offset){const [y,m,d]=start.split('-').map(Number);const first=new Date(y,m-1+offset,1);const last=new Date(first.getFullYear(),first.getMonth()+1,0).getDate();return `${first.getFullYear()}-${String(first.getMonth()+1).padStart(2,'0')}-${String(Math.min(d,last)).padStart(2,'0')}`;}
function showApp(on){$('auth').classList.toggle('hidden',on);$('app').classList.toggle('hidden',!on);$('logout').classList.toggle('hidden',!on)}
function msg(id,t){$(id).textContent=t}
async function auth(action){if(!db){msg('authmsg','Configure o arquivo config.js com os dados do Supabase primeiro.');return}const email=$('email').value.trim(),password=$('password').value;if(!email||!password){msg('authmsg','Informe e-mail e senha.');return}const r=action==='signup'?await db.auth.signUp({email,password}):await db.auth.signInWithPassword({email,password});if(r.error){msg('authmsg',r.error.message);return}if(action==='signup'&&!r.data.session){msg('authmsg','Conta criada. Confirme seu e-mail e depois entre.');return}currentUser=r.data.user;showApp(true);await load()}
$('login').onclick=()=>auth('login');$('signup').onclick=()=>auth('signup');
$('logout').onclick=async()=>{await db.auth.signOut();currentUser=null;showApp(false)};
async function load(){const {data,error}=await db.from('customers').select('*,sales(*,installments(*))').order('created_at',{ascending:false});if(error){alert('Erro ao carregar dados: '+error.message);return}records=data||[];render()}
function render(){const all=records.flatMap(c=>(c.sales||[]).flatMap(s=>(s.installments||[]).map(p=>({...p,customer:c.name,phone:c.phone}))));
$('clientCount').textContent=records.length;$('paidTotal').textContent=brl(all.filter(p=>p.status==='paid').reduce((a,p)=>a+Number(p.amount),0));$('openTotal').textContent=brl(all.filter(p=>p.status!=='paid').reduce((a,p)=>a+Number(p.amount),0));
const q=$('filter').value?.toLowerCase()||'';$('clients').innerHTML=records.filter(c=>c.name.toLowerCase().includes(q)).map(c=>`<article class="client"><h3>${esc(c.name)}</h3><small>${esc(c.phone||'WhatsApp não informado')}</small>${(c.sales||[]).map(s=>`<p><b>Venda: ${brl(s.total_amount)}</b></p>${(s.installments||[]).sort((a,b)=>a.due_date.localeCompare(b.due_date)).map(p=>`<div class="row"><div><b>${p.installment_number}/${p.installment_count} · ${brl(p.amount)}</b><br><small>${dateBR(p.due_date)}</small></div><div><span class="pill ${p.status==='paid'?'paid':'pending'}">${p.status==='paid'?'Paga':'Pendente'}</span><button data-pay="${p.id}" data-status="${p.status}">${p.status==='paid'?'Desfazer':'Marcar paga'}</button></div></div>`).join('')}`).join('')}${c.phone?`<a target="_blank" rel="noopener" href="https://wa.me/55${c.phone.replace(/\D/g,'')}">Abrir WhatsApp</a>`:''}</article>`).join('')||'<p class="muted">Nenhum cliente encontrado.</p>';
document.querySelectorAll('[data-pay]').forEach(b=>b.onclick=async()=>{const status=b.dataset.status==='paid'?'pending':'paid';const {error}=await db.from('installments').update({status}).eq('id',b.dataset.pay);if(error)alert(error.message);else load()})}
function esc(s){return String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}
$('filter').oninput=render;
document.querySelectorAll('.tab').forEach(b=>b.onclick=()=>{document.querySelectorAll('.tab').forEach(x=>x.classList.toggle('active',x===b));$('new').classList.toggle('hidden',b.dataset.tab!=='new');$('list').classList.toggle('hidden',b.dataset.tab!=='list')});
$('saleForm').onsubmit=async e=>{e.preventDefault();if(!db||!currentUser)return;const amount=Number($('amount').value),count=Number($('parts').value),first=$('firstDue').value;if(!Number.isFinite(amount)||amount<=0||count<1||count>60)return;msg('formmsg','Salvando...');const {data:customer,error:ce}=await db.from('customers').insert({user_id:currentUser.id,name:$('customer').value.trim(),phone:$('phone').value.trim(),notes:$('notes').value.trim()}).select().single();if(ce){msg('formmsg',ce.message);return}const {data:sale,error:se}=await db.from('sales').insert({user_id:currentUser.id,customer_id:customer.id,total_amount:amount,installment_count:count}).select().single();if(se){msg('formmsg',se.message);return}let vals=Array.from({length:count},(_,i)=>Math.round(amount/count*100)/100);vals[count-1]=Math.round((vals[count-1]+amount-vals.reduce((a,b)=>a+b,0))*100)/100;const rows=vals.map((v,i)=>({user_id:currentUser.id,sale_id:sale.id,installment_number:i+1,installment_count:count,amount:v,due_date:monthDate(first,i),status:'pending'}));const {error:ie}=await db.from('installments').insert(rows);if(ie){msg('formmsg','Venda criada, mas houve erro nas parcelas: '+ie.message);return}$('saleForm').reset();$('parts').value=1;msg('formmsg','Venda cadastrada com sucesso!');await load();document.querySelector('[data-tab="list"]').click()};

// Inscrição Web Push: a permissão só é solicitada após toque explícito do usuário.
function urlBase64ToUint8Array(base64String){const padding='='.repeat((4-base64String.length%4)%4);const base64=(base64String+padding).replace(/-/g,'+').replace(/_/g,'/');const raw=atob(base64);return Uint8Array.from([...raw].map(c=>c.charCodeAt(0)));}

async function enablePush(){
  const button = $('enablePush');

  if (
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  ) {
    msg('pushmsg', 'Este navegador não oferece suporte a notificações push.');
    return;
  }

  if (!cfg.VAPID_PUBLIC_KEY) {
    msg('pushmsg', 'A chave pública VAPID não está configurada.');
    return;
  }

  if (!db || !currentUser) {
    msg('pushmsg', 'Entre na sua conta para ativar as notificações.');
    return;
  }

  button.disabled = true;
  msg('pushmsg', 'Verificando inscrição neste iPhone...');

  try {
    const permission = await Notification.requestPermission();

    if (permission !== 'granted') {
      msg('pushmsg', 'Permissão de notificações não concedida.');
      return;
    }

    const registration = await navigator.serviceWorker.ready;
    const applicationKey = urlBase64ToUint8Array(cfg.VAPID_PUBLIC_KEY);

    let subscription = await registration.pushManager.getSubscription();

    if (subscription) {
      const oldKey = subscription.options.applicationServerKey;

      const sameKey = oldKey &&
        oldKey.byteLength === applicationKey.byteLength &&
        new Uint8Array(oldKey).every(
          (value, index) => value === applicationKey[index]
        );

      if (!sameKey) {
        const oldEndpoint = subscription.endpoint;

        await subscription.unsubscribe();

        const { error } = await db
          .from('push_subscriptions')
          .delete()
          .eq('endpoint', oldEndpoint)
          .eq('user_id', currentUser.id);

        if (error) throw error;

        subscription = null;
      }
    }

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationKey
      });
    }

    const payload = subscription.toJSON();

    const { error } = await db
      .from('push_subscriptions')
      .upsert({
        user_id: currentUser.id,
        endpoint: payload.endpoint,
        subscription: payload
      }, {
        onConflict: 'endpoint'
      });

    if (error) throw error;

    msg('pushmsg', 'Notificações ativadas neste iPhone.');

  } catch (error) {
    console.error('Erro ao ativar notificações:', error);
    msg('pushmsg', 'Não foi possível ativar: ' + (error?.message || 'erro desconhecido'));
  } finally {
    button.disabled = false;
  }
}

$('enablePush').onclick = enablePush;
