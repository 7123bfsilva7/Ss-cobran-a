
const cfg = window.SS_CONFIG || {};
const ready = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_URL.includes("SEU-PROJETO");
const db = ready ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY) : null;

const $ = id => document.getElementById(id);
let currentUser = null;
let records = [];
let notificationPreferences = {
  general_enabled: true,
  morning_enabled: false,
  evening_enabled: true
};

const brl = n => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const dateBR = s => new Date(s + "T12:00:00").toLocaleDateString("pt-BR");

function monthDate(start, offset) {
  const [y, m, d] = start.split("-").map(Number);
  const first = new Date(y, m - 1 + offset, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
}

function showApp(on) {
  $("auth").classList.toggle("hidden", on);
  $("app").classList.toggle("hidden", !on);
  $("logout").classList.toggle("hidden", !on);
}

function msg(id, text) {
  const element = $(id);
  if (element) element.textContent = text;
}

function setPreferenceButton(id, enabled, onText, offText, disabled = false) {
  const button = $(id);
  if (!button) return;
  button.textContent = enabled ? onText : offText;
  button.classList.toggle("active", Boolean(enabled));
  button.setAttribute("aria-pressed", String(Boolean(enabled)));
  button.disabled = disabled;
}

function renderNotificationPreferences() {
  setPreferenceButton(
    "notificationsMasterToggle",
    notificationPreferences.general_enabled,
    "Notificações gerais: ativadas",
    "Notificações gerais: desativadas"
  );
  setPreferenceButton(
    "morningToggle",
    notificationPreferences.morning_enabled,
    "Aviso das 07h: ativado",
    "Aviso das 07h: desativado",
    !notificationPreferences.general_enabled
  );
  setPreferenceButton(
    "eveningToggle",
    notificationPreferences.evening_enabled,
    "Aviso das 18h: ativado",
    "Aviso das 18h: desativado",
    !notificationPreferences.general_enabled
  );
}

async function loadNotificationPreferences() {
  if (!db || !currentUser) return;

  const { data, error } = await db
    .from("notification_preferences")
    .select("general_enabled,morning_enabled,evening_enabled")
    .eq("user_id", currentUser.id)
    .maybeSingle();

  if (error) {
    console.error("Erro ao carregar preferências:", error);
    msg("notificationmsg", "Não foi possível carregar as preferências. Confira sua conexão e tente novamente.");
    renderNotificationPreferences();
    return;
  }

  if (data) {
    notificationPreferences = {
      general_enabled: data.general_enabled ?? true,
      morning_enabled: data.morning_enabled ?? false,
      evening_enabled: data.evening_enabled ?? true
    };
  } else {
    const defaults = {
      user_id: currentUser.id,
      ...notificationPreferences
    };
    const { error: insertError } = await db
      .from("notification_preferences")
      .upsert(defaults, { onConflict: "user_id", ignoreDuplicates: true });

    if (insertError) {
      console.error("Erro ao criar preferências padrão:", insertError);
      msg("notificationmsg", "Não foi possível inicializar as preferências. Confira a tabela e as políticas RLS.");
    }
  }

  renderNotificationPreferences();
}

async function saveNotificationPreference(field) {
  if (!db || !currentUser) {
    msg("notificationmsg", "Entre na sua conta para alterar as preferências.");
    return;
  }

  const buttonIds = ["notificationsMasterToggle", "morningToggle", "eveningToggle"];
  buttonIds.forEach(id => { if ($(id)) $(id).disabled = true; });
  msg("notificationmsg", "Salvando preferência...");

  const nextValue = !notificationPreferences[field];
  const nextPreferences = { ...notificationPreferences, [field]: nextValue };

  const { error } = await db
    .from("notification_preferences")
    .upsert({
      user_id: currentUser.id,
      ...nextPreferences,
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });

  if (error) {
    console.error("Erro ao salvar preferência:", error);
    msg("notificationmsg", "Não foi possível salvar: " + error.message);
  } else {
    notificationPreferences = nextPreferences;
    msg("notificationmsg", "Preferências salvas. Elas serão respeitadas nos próximos horários de envio.");
  }

  renderNotificationPreferences();
}

$("notificationsMasterToggle").onclick = () => saveNotificationPreference("general_enabled");
$("morningToggle").onclick = () => saveNotificationPreference("morning_enabled");
$("eveningToggle").onclick = () => saveNotificationPreference("evening_enabled");

async function auth(action) {
  if (!db) {
    msg("authmsg", "Configure o arquivo config.js com os dados do Supabase primeiro.");
    return;
  }

  const email = $("email").value.trim();
  const password = $("password").value;
  if (!email || !password) {
    msg("authmsg", "Informe e-mail e senha.");
    return;
  }

  const result = action === "signup"
    ? await db.auth.signUp({ email, password })
    : await db.auth.signInWithPassword({ email, password });

  if (result.error) {
    msg("authmsg", result.error.message);
    return;
  }

  if (action === "signup" && !result.data.session) {
    msg("authmsg", "Conta criada. Confirme seu e-mail e depois entre.");
    return;
  }

  currentUser = result.data.user;
  showApp(true);
  await load();
}

$("login").onclick = () => auth("login");
$("signup").onclick = () => auth("signup");

$("logout").onclick = async () => {
  if (db) await db.auth.signOut();
  currentUser = null;
  records = [];
  showApp(false);
};

async function load() {
  if (!db || !currentUser) return;

  const { data, error } = await db
    .from("customers")
    .select("*,sales(*,installments(*))")
    .order("created_at", { ascending: false });

  if (error) {
    alert("Erro ao carregar dados: " + error.message);
    return;
  }

  records = data || [];
  render();
  await loadNotificationPreferences();
}

function render() {
  const all = records.flatMap(customer =>
    (customer.sales || []).flatMap(sale =>
      (sale.installments || []).map(installment => ({
        ...installment,
        customer: customer.name,
        phone: customer.phone
      }))
    )
  );

  $("clientCount").textContent = records.length;
  $("paidTotal").textContent = brl(all.filter(p => p.status === "paid").reduce((sum, p) => sum + Number(p.amount), 0));
  $("openTotal").textContent = brl(all.filter(p => p.status !== "paid").reduce((sum, p) => sum + Number(p.amount), 0));

  const query = $("filter").value?.toLowerCase() || "";
  $("clients").innerHTML = records
    .filter(customer => String(customer.name || "").toLowerCase().includes(query))
    .map(customer => `
      <article class="client">
        <h3>${esc(customer.name)}</h3>
        <small>${esc(customer.phone || "WhatsApp não informado")}</small>
        ${(customer.sales || []).map(sale => `
          <p><b>Venda: ${brl(sale.total_amount)}</b></p>
          ${(sale.installments || [])
            .sort((a, b) => a.due_date.localeCompare(b.due_date))
            .map(p => `
              <div class="row">
                <div>
                  <b>${p.installment_number}/${p.installment_count} · ${brl(p.amount)}</b><br>
                  <small>${dateBR(p.due_date)}</small>
                </div>
                <div>
                  <span class="pill ${p.status === "paid" ? "paid" : "pending"}">${p.status === "paid" ? "Paga" : "Pendente"}</span>
                  <button data-pay="${p.id}" data-status="${p.status}">${p.status === "paid" ? "Desfazer" : "Marcar paga"}</button>
                </div>
              </div>
            `).join("")}
        `).join("")}
        ${customer.phone ? `<a target="_blank" rel="noopener" href="https://wa.me/55${String(customer.phone).replace(/\D/g, "")}">Abrir WhatsApp</a>` : ""}
      </article>
    `).join("") || '<p class="muted">Nenhum cliente encontrado.</p>';

  document.querySelectorAll("[data-pay]").forEach(button => {
    button.onclick = async () => {
      const status = button.dataset.status === "paid" ? "pending" : "paid";
      const { error } = await db
        .from("installments")
        .update({ status })
        .eq("id", button.dataset.pay)
        .eq("user_id", currentUser.id);

      if (error) alert(error.message);
      else await load();
    };
  });
}

function esc(value) {
  return String(value || "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

$("filter").oninput = render;

document.querySelectorAll(".tab").forEach(button => {
  button.onclick = () => {
    document.querySelectorAll(".tab").forEach(item => item.classList.toggle("active", item === button));
    $("new").classList.toggle("hidden", button.dataset.tab !== "new");
    $("list").classList.toggle("hidden", button.dataset.tab !== "list");
  };
});

$("saleForm").onsubmit = async event => {
  event.preventDefault();
  if (!db || !currentUser) return;

  const amount = Number($("amount").value);
  const count = Number($("parts").value);
  const firstDue = $("firstDue").value;

  if (!Number.isFinite(amount) || amount <= 0 || count < 1 || count > 60 || !firstDue) return;

  msg("formmsg", "Salvando...");

  const { data: customer, error: customerError } = await db
    .from("customers")
    .insert({
      user_id: currentUser.id,
      name: $("customer").value.trim(),
      phone: $("phone").value.trim(),
      notes: $("notes").value.trim()
    })
    .select()
    .single();

  if (customerError) {
    msg("formmsg", customerError.message);
    return;
  }

  const { data: sale, error: saleError } = await db
    .from("sales")
    .insert({
      user_id: currentUser.id,
      customer_id: customer.id,
      total_amount: amount,
      installment_count: count
    })
    .select()
    .single();

  if (saleError) {
    msg("formmsg", saleError.message);
    return;
  }

  const values = Array.from({ length: count }, (_, index) => Math.round(amount / count * 100) / 100);
  values[count - 1] = Math.round((values[count - 1] + amount - values.reduce((sum, value) => sum + value, 0)) * 100) / 100;

  const rows = values.map((value, index) => ({
    user_id: currentUser.id,
    sale_id: sale.id,
    installment_number: index + 1,
    installment_count: count,
    amount: value,
    due_date: monthDate(firstDue, index),
    status: "pending"
  }));

  const { error: installmentsError } = await db.from("installments").insert(rows);
  if (installmentsError) {
    msg("formmsg", "Venda criada, mas houve erro nas parcelas: " + installmentsError.message);
    return;
  }

  $("saleForm").reset();
  $("parts").value = 1;
  msg("formmsg", "Venda cadastrada com sucesso!");
  await load();
  document.querySelector('[data-tab="list"]').click();
};

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  return Uint8Array.from([...raw].map(char => char.charCodeAt(0)));
}

async function enablePush() {
  const button = $("enablePush");

  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    msg("pushmsg", "Este navegador não oferece suporte a notificações push. Abra o app instalado pela Tela de Início no iPhone.");
    return;
  }

  if (!cfg.VAPID_PUBLIC_KEY) {
    msg("pushmsg", "A chave pública de notificações não está configurada.");
    return;
  }

  if (!db || !currentUser) {
    msg("pushmsg", "Entre na sua conta para ativar as notificações.");
    return;
  }

  button.disabled = true;
  msg("pushmsg", "Solicitando permissão...");

  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") {
      msg("pushmsg", "Permissão não concedida. Você pode alterá-la nos Ajustes do iPhone.");
      return;
    }

    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(cfg.VAPID_PUBLIC_KEY)
      });
    }

    const payload = subscription.toJSON();
    const { error } = await db
      .from("push_subscriptions")
      .upsert({
        user_id: currentUser.id,
        endpoint: payload.endpoint,
        subscription: payload
      }, { onConflict: "endpoint" });

    if (error) throw error;
    msg("pushmsg", "Notificações ativadas neste iPhone.");
  } catch (error) {
    console.error(error);
    msg("pushmsg", "Não foi possível ativar: " + (error?.message || "erro desconhecido"));
  } finally {
    button.disabled = false;
  }
}

$("enablePush").onclick = enablePush;

async function init() {
  if (!db) {
    showApp(false);
    msg("authmsg", "Antes de usar, configure o Supabase conforme o arquivo LEIA-ME.md.");
    return;
  }

  const { data, error } = await db.auth.getSession();
  if (error) {
    msg("authmsg", error.message);
    showApp(false);
    return;
  }

  if (data.session) {
    currentUser = data.session.user;
    showApp(true);
    await load();
  } else {
    showApp(false);
  }

  db.auth.onAuthStateChange((_event, session) => {
    if (session) {
      currentUser = session.user;
      showApp(true);
      load();
    } else {
      currentUser = null;
      records = [];
      showApp(false);
    }
  });
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(console.error);
}

init();
