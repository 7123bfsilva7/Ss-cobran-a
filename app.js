const cfg = window.SS_CONFIG || {};
const ready = Boolean(
  cfg.SUPABASE_URL &&
  cfg.SUPABASE_ANON_KEY &&
  !cfg.SUPABASE_URL.includes("SEU-PROJETO")
);
const db = ready
  ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
  : null;

const $ = id => document.getElementById(id);

let currentUser = null;
let records = [];
let routes = [];
let notificationPreferences = {
  general_enabled: true,
  morning_enabled: false,
  evening_enabled: true
};

let activePage = "home";
let selectedCustomer = null;

const brl = value =>
  Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
  });

const today = () => {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0")
  ].join("-");
};

const dateBR = value => {
  if (!value) return "—";
  return new Date(value + "T12:00:00").toLocaleDateString("pt-BR");
};

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function monthDate(start, offset) {
  const [year, month, day] = start.split("-").map(Number);
  const first = new Date(year, month - 1 + offset, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();

  return [
    first.getFullYear(),
    String(first.getMonth() + 1).padStart(2, "0"),
    String(Math.min(day, last)).padStart(2, "0")
  ].join("-");
}

function showApp(on) {
  $("auth")?.classList.toggle("hidden", on);
  $("app")?.classList.toggle("hidden", !on);
  $("logout")?.classList.toggle("hidden", !on);
}

function msg(id, text) {
  const element = $(id);
  if (element) element.textContent = text;
}

/* =====================================================
   AUTENTICAÇÃO
===================================================== */

async function auth(action) {
  if (!db) {
    msg("authmsg", "Configure o arquivo config.js com os dados do Supabase.");
    return;
  }

  const email = $("email")?.value.trim();
  const password = $("password")?.value;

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
    msg("authmsg", "Conta criada. Confirme seu e-mail para entrar.");
    return;
  }

  currentUser = result.data.user;
  showApp(true);
  await load();
}

$("login")?.addEventListener("click", () => auth("login"));
$("signup")?.addEventListener("click", () => auth("signup"));

$("logout")?.addEventListener("click", async () => {
  if (db) await db.auth.signOut();

  currentUser = null;
  records = [];
  routes = [];
  showApp(false);
});

/* =====================================================
   CARREGAMENTO DOS DADOS
===================================================== */

async function load() {
  if (!db || !currentUser) return;

  const [customersResult, routesResult] = await Promise.all([
    db
      .from("customers")
      .select("*,sales(*,installments(*))")
      .order("created_at", { ascending: false }),

    db
      .from("routes")
      .select("*")
      .order("name", { ascending: true })
  ]);

  if (customersResult.error) {
    console.error(customersResult.error);
    alert("Erro ao carregar clientes: " + customersResult.error.message);
    return;
  }

  if (routesResult.error) {
    console.error(routesResult.error);
    alert("Erro ao carregar rotas: " + routesResult.error.message);
    return;
  }

  records = customersResult.data || [];
  routes = routesResult.data || [];

  render();
  await loadNotificationPreferences();
}

function allInstallments() {
  return records.flatMap(customer =>
    (customer.sales || []).flatMap(sale =>
      (sale.installments || []).map(installment => ({
        ...installment,
        sale,
        customer
      }))
    )
  );
}

function installmentSituation(installment) {
  if (installment.status === "paid") return "Recebido";
  if (installment.due_date < today()) return "Vencido";
  return "Rebote";
}

function getTotals(items) {
  return {
    rebote: items
      .filter(item => item.status !== "paid" && item.due_date >= today())
      .reduce((sum, item) => sum + Number(item.amount), 0),

    received: items
      .filter(item => item.status === "paid")
      .reduce((sum, item) => sum + Number(item.amount), 0),

    overdue: items
      .filter(item => item.status !== "paid" && item.due_date < today())
      .reduce((sum, item) => sum + Number(item.amount), 0)
  };
}

/* =====================================================
   RESUMO
===================================================== */

function render() {
  const installments = allInstallments();
  const totals = getTotals(installments);

  if ($("clientCount")) $("clientCount").textContent = records.length;
  if ($("paidTotal")) $("paidTotal").textContent = brl(totals.received);
  if ($("openTotal")) {
    $("openTotal").textContent = brl(totals.rebote + totals.overdue);
  }

  renderToday();
  renderClients();
  renderRoutes();
  renderCalendar();
}

function renderToday() {
  const dueToday = allInstallments().filter(item =>
    item.status !== "paid" && item.due_date === today()
  );

  const total = dueToday.reduce(
    (sum, item) => sum + Number(item.amount), 0
  );

  if ($("todayTotal")) $("todayTotal").textContent = brl(total);
  if ($("todayCount")) $("todayCount").textContent = dueToday.length;

  const list = $("todayList");
  if (list) {
    list.innerHTML = dueToday.map(item => `
      <article class="client">
        <strong>${esc(item.customer.name)}</strong>
        <span>${brl(item.amount)}</span>
      </article>
    `).join("") || "<p>Nenhuma cobrança para hoje.</p>";
  }
}

/* =====================================================
   CLIENTES
===================================================== */

function renderClients() {
  const container = $("clients");
  if (!container) return;

  const query = $("filter")?.value.toLowerCase() || "";

  const filtered = records.filter(customer =>
    String(customer.name || "").toLowerCase().includes(query)
  );

  container.innerHTML = filtered.map(customer => {
    const customerInstallments = (customer.sales || []).flatMap(sale =>
      (sale.installments || []).map(item => ({
        ...item,
        sale
      }))
    );

    return `
      <article class="client">
        <h3>${esc(customer.name)}</h3>
        <p>${esc(customer.phone || "Telefone não informado")}</p>
        <p>CPF: ${esc(customer.cpf || "Não informado")}</p>
        <p>Rota: ${esc(routes.find(r => r.id === customer.route_id)?.name || "Sem rota")}</p>

        <button type="button" data-customer="${customer.id}">
          Ver detalhes
        </button>

        ${customer.phone ? `
          <a target="_blank" rel="noopener"
             href="https://wa.me/55${String(customer.phone).replace(/\D/g, "")}">
            WhatsApp
          </a>
        ` : ""}

        <div class="customer-installments">
          ${customerInstallments.map(item => `
            <div class="row">
              <div>
                <strong>${brl(item.amount)}</strong>
                <small>${dateBR(item.due_date)}</small>
              </div>
              <div>
                <span class="pill ${item.status === "paid" ? "paid" : "pending"}">
                  ${installmentSituation(item)}
                </span>
                <button type="button"
                  data-pay="${item.id}"
                  data-status="${item.status}">
                  ${item.status === "paid" ? "Desfazer" : "Marcar paga"}
                </button>
              </div>
            </div>
          `).join("")}
        </div>
      </article>
    `;
  }).join("") || "<p>Nenhum cliente encontrado.</p>";

  container.querySelectorAll("[data-pay]").forEach(button => {
    button.onclick = () => togglePayment(button);
  });

  container.querySelectorAll("[data-customer]").forEach(button => {
    button.onclick = () => showCustomerDetails(button.dataset.customer);
  });
}

async function togglePayment(button) {
  const nextStatus = button.dataset.status === "paid" ? "pending" : "paid";

  const { error } = await db
    .from("installments")
    .update({ status: nextStatus })
    .eq("id", button.dataset.pay)
    .eq("user_id", currentUser.id);

  if (error) {
    alert("Não foi possível atualizar: " + error.message);
    return;
  }

  await load();
}

function showCustomerDetails(id) {
  const customer = records.find(item => item.id === id);
  if (!customer) return;

  const installments = (customer.sales || []).flatMap(sale =>
    (sale.installments || []).map(item => ({
      ...item,
      sale
    }))
  );

  const details = installments.map(item => `
    ${item.installment_number}/${item.installment_count}
    — ${brl(item.amount)}
    — ${dateBR(item.due_date)}
    — ${installmentSituation(item)}
  `).join("\n");

  alert(
    `${customer.name}\n` +
    `Telefone: ${customer.phone || "Não informado"}\n` +
    `CPF: ${customer.cpf || "Não informado"}\n\n` +
    `${details || "Nenhuma nota cadastrada."}`
  );
}

$("filter")?.addEventListener("input", renderClients);

/* =====================================================
   CADASTRO DE CLIENTES
===================================================== */

async function createCustomer(data) {
  if (!data.name || !data.route_id) {
    throw new Error("Informe o nome e selecione uma rota.");
  }

  const { error } = await db.from("customers").insert({
    user_id: currentUser.id,
    name: data.name.trim(),
    phone: data.phone?.trim() || null,
    cpf: data.cpf?.trim() || null,
    route_id: data.route_id,
    notes: data.notes?.trim() || null
  });

  if (error) throw error;

  await load();
}

/* =====================================================
   ROTAS
===================================================== */

function renderRoutes() {
  const container = $("routesList");
  if (!container) return;

  container.innerHTML = routes.map(route => {
    const customersInRoute = records.filter(
      customer => customer.route_id === route.id
    );

    const customerIds = new Set(customersInRoute.map(c => c.id));

    const items = allInstallments().filter(item =>
      customerIds.has(item.customer.id)
    );

    const totals = getTotals(items);

    return `
      <article class="client">
        <h3>${esc(route.name)}</h3>
        <p>${customersInRoute.length} clientes</p>
        <p>Rebotes: ${brl(totals.rebote)}</p>
        <p>Recebidos: ${brl(totals.received)}</p>
        <p>Vencidos: ${brl(totals.overdue)}</p>
      </article>
    `;
  }).join("") || "<p>Nenhuma rota cadastrada.</p>";
}

async function createRoute(name) {
  if (!name?.trim()) throw new Error("Informe o nome da rota.");

  const { error } = await db.from("routes").insert({
    user_id: currentUser.id,
    name: name.trim()
  });

  if (error) throw error;

  await load();
}

/* =====================================================
   NOTAS E VENDAS
===================================================== */

async function createSale(data) {
  const amount = Number(data.amount);
  const count = Number(data.count);
  const firstDue = data.firstDue;

  if (!data.customerId) throw new Error("Selecione um cliente.");
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Informe um valor válido.");
  }
  if (!Number.isInteger(count) || count < 1 || count > 60) {
    throw new Error("Quantidade de parcelas inválida.");
  }
  if (!firstDue) throw new Error("Informe o vencimento.");

  const { data: sale, error: saleError } = await db
    .from("sales")
    .insert({
      user_id: currentUser.id,
      customer_id: data.customerId,
      total_amount: amount,
      installment_count: count,
      is_rebote: Boolean(data.isRebote)
    })
    .select()
    .single();

  if (saleError) throw saleError;

  const totalCents = Math.round(amount * 100);
  const baseCents = Math.floor(totalCents / count);
  const remainder = totalCents - baseCents * count;

  const rows = Array.from({ length: count }, (_, index) => ({
    user_id: currentUser.id,
    sale_id: sale.id,
    installment_number: index + 1,
    installment_count: count,
    amount: (baseCents + (index === count - 1 ? remainder : 0)) / 100,
    due_date: monthDate(firstDue, index),
    status: "pending"
  }));

  const { error: installmentsError } = await db
    .from("installments")
    .insert(rows);

  if (installmentsError) {
    throw new Error(
      "A nota foi criada, mas houve erro ao cadastrar as parcelas: " +
      installmentsError.message
    );
  }

  await load();
}

/* Formulário antigo de venda, mantido para compatibilidade */
$("saleForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  const formMessage = $("formmsg");
  if (formMessage) formMessage.textContent = "Salvando...";

  try {
    const name = $("customer")?.value.trim();
    const phone = $("phone")?.value.trim();
    const amount = Number($("amount")?.value);
    const count = Number($("parts")?.value);
    const firstDue = $("firstDue")?.value;
    const notes = $("notes")?.value.trim();

    if (!name) throw new Error("Informe o nome do cliente.");

    const { data: customer, error } = await db
      .from("customers")
      .insert({
        user_id: currentUser.id,
        name,
        phone,
        notes
      })
      .select()
      .single();

    if (error) throw error;

    await createSale({
      customerId: customer.id,
      amount,
      count,
      firstDue
    });

    $("saleForm").reset();
    if ($("parts")) $("parts").value = 1;
    if (formMessage) formMessage.textContent = "Venda cadastrada com sucesso!";
  } catch (error) {
    if (formMessage) formMessage.textContent = error.message;
  }
});

/* =====================================================
   CALENDÁRIO SEMANAL
===================================================== */

function renderCalendar() {
  const container = $("calendar");
  if (!container) return;

  const base = new Date();
  const weekday = base.getDay();
  const sunday = new Date(base);
  sunday.setDate(base.getDate() - weekday);

  const names = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

  container.innerHTML = names.map((name, index) => {
    const day = new Date(sunday);
    day.setDate(sunday.getDate() + index);

    const date = [
      day.getFullYear(),
      String(day.getMonth() + 1).padStart(2, "0"),
      String(day.getDate()).padStart(2, "0")
    ].join("-");

    const items = allInstallments().filter(item =>
      item.status !== "paid" && item.due_date === date
    );

    const total = items.reduce(
      (sum, item) => sum + Number(item.amount), 0
    );

    return `
      <button type="button" class="calendar-day"
        data-calendar-date="${date}">
        <small>${name}</small>
        <strong>${day.getDate()}</strong>
        ${items.length ? '<span class="calendar-dot"></span>' : ""}
        <small>${brl(total)}</small>
      </button>
    `;
  }).join("");

  container.querySelectorAll("[data-calendar-date]").forEach(button => {
    button.onclick = () => showDay(button.dataset.calendarDate);
  });
}

function showDay(date) {
  const items = allInstallments().filter(item =>
    item.status !== "paid" && item.due_date === date
  );

  const total = items.reduce(
    (sum, item) => sum + Number(item.amount), 0
  );

  const description = items.map(item =>
    `${item.customer.name} — ${brl(item.amount)}`
  ).join("\n");

  alert(
    `${dateBR(date)}\nTotal: ${brl(total)}\n\n` +
    (description || "Nenhuma cobrança neste dia.")
  );
}

/* =====================================================
   NAVEGAÇÃO
===================================================== */

function openPage(page) {
  activePage = page;

  document.querySelectorAll("[data-page]").forEach(element => {
    element.classList.toggle("active", element.dataset.page === page);
  });

  document.querySelectorAll(".app-page").forEach(element => {
    element.classList.toggle("hidden", element.id !== `page-${page}`);
  });
}

document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", () => openPage(button.dataset.page));
});

/* =====================================================
   PREFERÊNCIAS DE NOTIFICAÇÃO
===================================================== */

function renderNotificationPreferences() {
  const settings = [
    ["notificationsMasterToggle", "general_enabled", "Notificações gerais"],
    ["morningToggle", "morning_enabled", "Bom dia — 07:00"],
    ["eveningToggle", "evening_enabled", "Boa noite — 18:00"]
  ];

  settings.forEach(([id, field, label]) => {
    const button = $(id);
    if (!button) return;

    const enabled = Boolean(notificationPreferences[field]);

    button.textContent = `${label}: ${enabled ? "ativadas" : "desativadas"}`;
    button.classList.toggle("active", enabled);
    button.setAttribute("aria-pressed", String(enabled));

    if (field !== "general_enabled") {
      button.disabled = !notificationPreferences.general_enabled;
    }
  });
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
    msg("notificationmsg", "Não foi possível carregar as preferências.");
    return;
  }

  if (data) {
    notificationPreferences = {
      general_enabled: data.general_enabled ?? true,
      morning_enabled: data.morning_enabled ?? false,
      evening_enabled: data.evening_enabled ?? true
    };
  } else {
    const { error: insertError } = await db
      .from("notification_preferences")
      .upsert({
        user_id: currentUser.id,
        ...notificationPreferences
      }, { onConflict: "user_id", ignoreDuplicates: true });

    if (insertError) console.error(insertError);
  }

  renderNotificationPreferences();
}

async function saveNotificationPreference(field) {
  if (!db || !currentUser) return;

  const next = {
    ...notificationPreferences,
    [field]: !notificationPreferences[field]
  };

  const { error } = await db
    .from("notification_preferences")
    .upsert({
      user_id: currentUser.id,
      ...next,
      updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });

  if (error) {
    msg("notificationmsg", "Erro ao salvar: " + error.message);
    return;
  }

  notificationPreferences = next;
  renderNotificationPreferences();
  msg("notificationmsg", "Preferências salvas.");
}

$("notificationsMasterToggle")?.addEventListener("click", () =>
  saveNotificationPreference("general_enabled")
);

$("morningToggle")?.addEventListener("click", () =>
  saveNotificationPreference("morning_enabled")
);

$("eveningToggle")?.addEventListener("click", () =>
  saveNotificationPreference("evening_enabled")
);

/* =====================================================
   WEB PUSH — MANTIDO
===================================================== */

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const raw = atob(base64);

  return Uint8Array.from(
    [...raw].map(char => char.charCodeAt(0))
  );
}

async function enablePush() {
  const button = $("enablePush");

  if (!("serviceWorker" in navigator) ||
      !("PushManager" in window) ||
      !("Notification" in window)) {
    msg("pushmsg", "Este navegador não oferece suporte a notificações push.");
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

  if (button) button.disabled = true;
  msg("pushmsg", "Solicitando permissão...");

  try {
    const permission = await Notification.requestPermission();

    if (permission !== "granted") {
      msg("pushmsg", "Permissão não concedida. Confira os Ajustes do iPhone.");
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
    msg("pushmsg", "Não foi possível ativar: " + error.message);
  } finally {
    if (button) button.disabled = false;
  }
}

$("enablePush")?.addEventListener("click", enablePush);

/* =====================================================
   INICIALIZAÇÃO
===================================================== */

async function init() {
  if (!db) {
    showApp(false);
    msg("authmsg", "Configure o arquivo config.js com os dados do Supabase.");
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
      routes = [];
      showApp(false);
    }
  });
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(console.error);
}

init();