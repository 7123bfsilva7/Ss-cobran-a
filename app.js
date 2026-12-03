
const cfg = window.SS_CONFIG || {};

const ready =
  cfg.SUPABASE_URL &&
  cfg.SUPABASE_ANON_KEY &&
  !cfg.SUPABASE_URL.includes("SEU-PROJETO");

const db = ready
  ? window.supabase.createClient(
      cfg.SUPABASE_URL,
      cfg.SUPABASE_ANON_KEY
    )
  : null;

const $ = id => document.getElementById(id);

let currentUser = null;
let records = [];
let routes = [];
let selectedCustomer = null;
let currentScreen = "homeScreen";
let selectedDayISO = null;

const brl = value =>
  Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
  });

const compactBRL = value => {
  const amount = Number(value || 0);

  if (amount === 0) return "—";

  if (amount >= 1000000) {
    return `R$ ${(amount / 1000000).toLocaleString("pt-BR", {
      maximumFractionDigits: 1
    })} mi`;
  }

  if (amount >= 1000) {
    return `R$ ${(amount / 1000).toLocaleString("pt-BR", {
      maximumFractionDigits: 1
    })} mil`;
  }

  return `R$ ${Math.round(amount).toLocaleString("pt-BR")}`;
};

const todayISO = () => {
  const d = new Date();

  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const dateBR = value => {
  if (!value) return "";

  const [y, m, d] = value.split("-");
  return `${d}/${m}/${y}`;
};

const esc = value =>
  String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);

const cleanPhone = value =>
  String(value || "").replace(/\D/g, "");

function msg(id, value) {
  const el = $(id);
  if (el) el.textContent = value;
}

function showApp(on) {
  $("auth").classList.toggle("hidden", on);
  $("app").classList.toggle("hidden", !on);
  $("logout").classList.toggle("hidden", !on);
}

/* =========================
   DADOS DAS COBRANÇAS
========================= */

function allInstallments() {
  return records.flatMap(customer =>
    (customer.sales || []).flatMap(sale =>
      (sale.installments || []).map(item => ({
        ...item,
        customerId: customer.id,
        customer: customer.name,
        phone: customer.phone,
        routeId: customer.route_id,
        saleRebote: sale.is_rebote === true
      }))
    )
  );
}

function rebotes() {
  return allInstallments().filter(item => item.saleRebote);
}

function pendingRebotes() {
  return rebotes().filter(item => item.status !== "paid");
}

function whatsappLink(phone) {
  const number = cleanPhone(phone);

  if (!number) return "";

  return `https://wa.me/55${number}`;
}

function installmentsForDay(date) {
  return pendingRebotes().filter(
    item => item.due_date === date
  );
}

function totalForDay(items) {
  return items.reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0
  );
}

/* =========================
   LOGIN E AUTENTICAÇÃO
========================= */

async function auth(action) {
  if (!db) {
    msg("authmsg", "Configure o Supabase no arquivo config.js.");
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
  await checkPushStatus();
}

$("login").onclick = () => auth("login");
$("signup").onclick = () => auth("signup");

$("logout").onclick = async () => {
  if (db) await db.auth.signOut();

  currentUser = null;
  records = [];
  routes = [];
  selectedDayISO = null;

  showApp(false);
  pushButtonState(false);
};

/* =========================
   CARREGAMENTO DOS DADOS
========================= */

async function load() {
  if (!db || !currentUser) return;

  msg("authmsg", "Carregando...");

  const [customersResult, routesResult] = await Promise.all([
    db.from("customers")
      .select("*,sales(*,installments(*))")
      .order("created_at", { ascending: false }),

    db.from("routes")
      .select("*")
      .order("created_at", { ascending: false })
  ]);

  if (customersResult.error) {
    alert("Erro ao carregar clientes: " + customersResult.error.message);
    return;
  }

  if (routesResult.error) {
    alert("Erro ao carregar rotas: " + routesResult.error.message);
    return;
  }

  records = customersResult.data || [];
  routes = routesResult.data || [];

  renderAll();

  msg("authmsg", "");
}

function renderAll() {
  renderHome();
  renderCustomers();
  renderRoutes();
  fillRouteSelect();
  renderCustomerResults();
}

/* =========================
   NAVEGAÇÃO ENTRE TELAS
========================= */

function openScreen(id) {
  document.querySelectorAll(
    "#homeScreen, .inner-screen"
  ).forEach(screen => {
    screen.classList.add("hidden");
  });

  const target = $(id);

  if (!target) return;

  target.classList.remove("hidden");
  currentScreen = id;

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

document.querySelectorAll("[data-screen]").forEach(button => {
  button.onclick = () => openScreen(button.dataset.screen);
});

document.querySelectorAll("[data-back]").forEach(button => {
  button.onclick = () => openScreen("homeScreen");
});

$("todayButton").onclick = () => {
  renderTodayList();
  openScreen("todayScreen");
};

/* =========================
   RESUMO E INDICADORES
========================= */

function renderHome() {
  const all = rebotes();
  const pending = pendingRebotes();

  const received = all.filter(
    item => item.status === "paid"
  );

  const overdue = pending.filter(
    item => item.due_date < todayISO()
  );

  const today = pending.filter(
    item => item.due_date === todayISO()
  );

  $("todayTotal").textContent = brl(totalForDay(today));

  $("todayDetails").textContent =
    `${today.length} cobranças · ${new Set(today.map(x => x.customerId)).size} clientes`;

  $("reboteCount").textContent = all.length;

  $("reboteTotal").textContent = brl(
    totalForDay(all)
  );

  $("receivedCount").textContent = received.length;

  $("receivedTotal").textContent = brl(
    totalForDay(received)
  );

  $("overdueCount").textContent = overdue.length;

  $("overdueTotal").textContent = brl(
    totalForDay(overdue)
  );

  renderCalendar();
}

/* =========================
   COBRANÇAS DE HOJE
========================= */

function renderTodayList() {
  const items = installmentsForDay(todayISO());

  renderChargeList("todayList", items);
}

/* =========================
   CALENDÁRIO SEMANAL
========================= */

function renderCalendar() {
  const today = new Date();
  const sunday = new Date(today);

  sunday.setDate(today.getDate() - today.getDay());
  sunday.setHours(0, 0, 0, 0);

  const items = pendingRebotes();
  const days = [];

  let weekTotal = 0;

  const dayNames = [
    "Dom",
    "Seg",
    "Ter",
    "Qua",
    "Qui",
    "Sex",
    "Sáb"
  ];

  for (let i = 0; i < 7; i++) {
    const date = new Date(sunday);

    date.setDate(sunday.getDate() + i);

    const iso =
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

    const dayItems = items.filter(
      item => item.due_date === iso
    );

    const amount = totalForDay(dayItems);

    weekTotal += amount;

    days.push({
      iso,
      day: dayNames[i],
      number: date.getDate(),
      amount,
      count: dayItems.length,
      hasPayments: dayItems.length > 0
    });
  }

  $("weekCalendar").innerHTML = days.map(day => `
    <button
      type="button"
      class="calendar-day
        ${day.iso === todayISO() ? "today" : ""}
        ${day.iso === selectedDayISO ? "selected" : ""}
        ${day.hasPayments ? "has-payments" : ""}"
      data-date="${day.iso}"
      aria-label="${day.day}, ${day.number} de ${dateBR(day.iso)}, ${day.count} cobranças, ${brl(day.amount)}">

      <small>${day.day}</small>
      <strong>${day.number}</strong>

      ${day.hasPayments
        ? '<span class="calendar-dot"></span>'
        : '<span class="calendar-dot-placeholder"></span>'
      }

      <span>${compactBRL(day.amount)}</span>
    </button>
  `).join("");

  $("weekTotal").textContent = brl(weekTotal);

  document.querySelectorAll(
    "#weekCalendar [data-date]"
  ).forEach(button => {
    button.onclick = () => {
      selectedDayISO = button.dataset.date;

      renderCalendar();
      renderSelectedDayPreview();
    };
  });

  if (selectedDayISO) {
    renderSelectedDayPreview();
  }
}

/* =========================
   RESUMO DO DIA SELECIONADO
========================= */

function renderSelectedDayPreview() {
  const preview = $("selectedDayPreview");

  if (!preview || !selectedDayISO) {
    preview?.classList.add("hidden");
    return;
  }

  const items = installmentsForDay(selectedDayISO);

  const total = totalForDay(items);

  const customerCount = new Set(
    items.map(item => item.customerId)
  ).size;

  $("selectedCalendarDay").textContent =
    `Cobranças de ${dateBR(selectedDayISO)}`;

  $("selectedCalendarDetails").textContent =
    `${items.length} cobranças · ${customerCount} clientes`;

  $("selectedCalendarTotal").textContent = brl(total);

  preview.classList.remove("hidden");
}

$("openSelectedDayButton").onclick = () => {
  if (!selectedDayISO) return;

  const items = installmentsForDay(selectedDayISO);

  $("selectedDayTitle").textContent =
    `Cobranças de ${dateBR(selectedDayISO)}`;

  renderChargeList("selectedDayList", items);

  openScreen("dayScreen");
};

/* =========================
   LISTA DE COBRANÇAS
========================= */

function renderChargeList(containerId, items) {
  const container = $(containerId);

  if (!container) return;

  if (!items.length) {
    container.innerHTML =
      '<p class="muted">Nenhuma cobrança pendente encontrada para esta data.</p>';
    return;
  }

  container.innerHTML = items.map(item => {
    const route = routes.find(
      r => r.id === item.routeId
    );

    const link = whatsappLink(item.phone);

    return `
      <article class="client">
        <div class="row">
          <div>
            <strong>${esc(item.customer)}</strong>
            <p>${brl(item.amount)}</p>
            <small>${esc(route?.name || "Sem rota")}</small>
          </div>

          ${link ? `
            <a class="whatsapp-button"
              href="${link}"
              target="_blank"
              rel="noopener">WhatsApp</a>
          ` : ""}
        </div>

        <button
          data-received="${item.id}"
          class="secondary">
          Marcar como recebido
        </button>
      </article>
    `;
  }).join("");

  container.querySelectorAll("[data-received]").forEach(button => {
    button.onclick = () => updateInstallment(button.dataset.received);
  });
}

/* =========================
   MARCAR RECEBIMENTO
========================= */

async function updateInstallment(id) {
  const { error } = await db
    .from("installments")
    .update({ status: "paid" })
    .eq("id", id)
    .eq("user_id", currentUser.id);

  if (error) {
    alert("Erro ao atualizar cobrança: " + error.message);
    return;
  }

  await load();

  if (currentScreen === "todayScreen") {
    renderTodayList();
  }

  if (currentScreen === "dayScreen" && selectedDayISO) {
    renderChargeList(
      "selectedDayList",
      installmentsForDay(selectedDayISO)
    );
  }

  if (selectedDayISO) {
    renderSelectedDayPreview();
  }
}

/* =========================
   CLIENTES
========================= */

$("newCustomerButton").onclick = () => {
  $("customerFormPanel").classList.toggle("hidden");
};

function fillRouteSelect() {
  $("newCustomerRoute").innerHTML =
    '<option value="">Sem rota vinculada</option>' +
    routes.map(route => `
      <option value="${route.id}">${esc(route.name)}</option>
    `).join("");
}

$("customerForm").onsubmit = async event => {
  event.preventDefault();

  const name = $("newCustomerName").value.trim();

  if (!name) return;

  msg("customerFormMsg", "Salvando cliente...");

  const payload = {
    user_id: currentUser.id,
    name,
    phone: $("newCustomerPhone").value.trim(),
    cpf: $("newCustomerCpf").value.trim(),
    address: $("newCustomerAddress").value.trim(),
    route_id: $("newCustomerRoute").value || null
  };

  const { error } = await db
    .from("customers")
    .insert(payload);

  if (error) {
    msg("customerFormMsg", error.message);
    return;
  }

  $("customerForm").reset();
  $("customerFormPanel").classList.add("hidden");

  msg("customerFormMsg", "Cliente cadastrado!");

  await load();
};

$("customerSearch").oninput = renderCustomers;

function renderCustomers() {
  const query = $("customerSearch").value.trim().toLowerCase();

  const filtered = records.filter(customer =>
    customer.name.toLowerCase().includes(query)
  );

  $("customerList").innerHTML = filtered.map(customer => {
    const customerRebotes = (customer.sales || [])
      .filter(sale => sale.is_rebote)
      .flatMap(sale => sale.installments || []);

    return `
      <article class="client">
        <h3>${esc(customer.name)}</h3>

        <small>${esc(customer.phone || "Telefone não informado")}</small>

        <p>
          <small>CPF: ${esc(customer.cpf || "Não informado")}</small>
        </p>

        <p>
          <small>Endereço: ${esc(customer.address || "Não informado")}</small>
        </p>

        <label>Rota
          <select data-customer-route="${customer.id}">
            <option value="">Sem rota</option>

            ${routes.map(r => `
              <option value="${r.id}" ${r.id === customer.route_id ? "selected" : ""}>
                ${esc(r.name)}
              </option>
            `).join("")}
          </select>
        </label>

        <p><b>${customerRebotes.length} rebotes cadastrados</b></p>

        ${customerRebotes.map(item => `
          <div class="row">
            <div>
              <b>${brl(item.amount)}</b><br>
              <small>${dateBR(item.due_date)}</small>
            </div>

            <span class="pill ${item.status === "paid" ? "paid" : "pending"}">
              ${item.status === "paid" ? "Recebido" : "Pendente"}
            </span>
          </div>
        `).join("")}

        ${customer.phone ? `
          <a href="${whatsappLink(customer.phone)}"
            target="_blank" rel="noopener">Abrir WhatsApp</a>
        ` : ""}
      </article>
    `;
  }).join("") || '<p class="muted">Nenhum cliente encontrado.</p>';

  document.querySelectorAll("[data-customer-route]").forEach(select => {
    select.onchange = async () => {
      const { error } = await db
        .from("customers")
        .update({ route_id: select.value || null })
        .eq("id", select.dataset.customerRoute)
        .eq("user_id", currentUser.id);

      if (error) {
        alert("Erro ao alterar rota: " + error.message);
        return;
      }

      await load();
    };
  });
}

/* =========================
   PESQUISA PARA REBOTE
========================= */

$("reboteCustomerSearch").oninput = renderCustomerResults;

function renderCustomerResults() {
  const query = $("reboteCustomerSearch").value.trim().toLowerCase();

  const filtered = records.filter(customer =>
    customer.name.toLowerCase().includes(query)
  ).slice(0, 10);

  $("reboteCustomerResults").innerHTML = filtered.map(customer => `
    <button type="button"
      class="customer-result"
      data-select-customer="${customer.id}">
      ${esc(customer.name)}
      <small>${esc(customer.phone || "Sem telefone")}</small>
    </button>
  `).join("");

  document.querySelectorAll("[data-select-customer]").forEach(button => {
    button.onclick = () => {
      selectedCustomer = records.find(
        c => c.id === button.dataset.selectCustomer
      );

      $("selectedCustomerId").value = selectedCustomer.id;
      $("reboteCustomerSearch").value = selectedCustomer.name;

      $("reboteCustomerResults").innerHTML = `
        <p class="muted">
          Cliente selecionado: ${esc(selectedCustomer.name)}
        </p>
      `;
    };
  });
}

/* =========================
   CADASTRAR REBOTE
========================= */

$("reboteForm").onsubmit = async event => {
  event.preventDefault();

  const customerId = $("selectedCustomerId").value;
  const amount = Number($("reboteAmount").value);
  const dueDate = $("reboteDueDate").value;

  if (!customerId) {
    msg("reboteFormMsg", "Selecione um cliente.");
    return;
  }

  if (!Number.isFinite(amount) || amount <= 0 || !dueDate) {
    msg("reboteFormMsg", "Informe valor e data válidos.");
    return;
  }

  msg("reboteFormMsg", "Salvando rebote...");

  const { data: sale, error: saleError } = await db
    .from("sales")
    .insert({
      user_id: currentUser.id,
      customer_id: customerId,
      total_amount: amount,
      installment_count: 1,
      is_rebote: true
    })
    .select()
    .single();

  if (saleError) {
    msg("reboteFormMsg", saleError.message);
    return;
  }

  const { error: installmentError } = await db
    .from("installments")
    .insert({
      user_id: currentUser.id,
      sale_id: sale.id,
      installment_number: 1,
      installment_count: 1,
      amount,
      due_date: dueDate,
      status: "pending"
    });

  if (installmentError) {
    msg(
      "reboteFormMsg",
      "O rebote foi criado, mas houve erro ao gravar a parcela. Não tente cadastrar novamente antes de conferir: " +
      installmentError.message
    );
    return;
  }

  $("reboteForm").reset();
  $("selectedCustomerId").value = "";
  selectedCustomer = null;

  msg("reboteFormMsg", "Rebote cadastrado com sucesso!");

  await load();
};

/* =========================
   ROTAS
========================= */

$("routeForm").onsubmit = async event => {
  event.preventDefault();

  const name = $("routeName").value.trim();

  if (!name) return;

  msg("routeFormMsg", "Salvando rota...");

  const { error } = await db
    .from("routes")
    .insert({
      user_id: currentUser.id,
      name
    });

  if (error) {
    msg("routeFormMsg", error.message);
    return;
  }

  $("routeForm").reset();

  msg("routeFormMsg", "Rota cadastrada!");

  await load();
};

function renderRoutes() {
  $("routeList").innerHTML = routes.map(route => {
    const count = records.filter(
      customer => customer.route_id === route.id
    ).length;

    return `
      <article class="client">
        <h3>${esc(route.name)}</h3>
        <p>${count} clientes vinculados</p>
      </article>
    `;
  }).join("") || '<p class="muted">Nenhuma rota cadastrada.</p>';
}

/* =========================
   NOTIFICAÇÕES PUSH
========================= */

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat(
    (4 - base64String.length % 4) % 4
  );

  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");

  const raw = atob(base64);

  return Uint8Array.from(
    [...raw].map(c => c.charCodeAt(0))
  );
}

function pushButtonState(active) {
  const button = $("enablePush");

  if (!button) return;

  button.classList.toggle("hidden", active);

  if (active) {
    msg("pushmsg", "Notificações ativadas neste iPhone.");
  }
}

async function checkPushStatus() {
  const button = $("enablePush");

  if (!button) return;

  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window) ||
    Notification.permission !== "granted" ||
    !db ||
    !currentUser
  ) {
    pushButtonState(false);
    return;
  }

  try {
    const registration = await navigator.serviceWorker.ready;

    const subscription =
      await registration.pushManager.getSubscription();

    if (!subscription) {
      pushButtonState(false);
      return;
    }

    const { data, error } = await db
      .from("push_subscriptions")
      .select("endpoint")
      .eq("user_id", currentUser.id)
      .eq("endpoint", subscription.endpoint)
      .maybeSingle();

    if (error) throw error;

    pushButtonState(!!data);

  } catch (error) {
    console.error("Erro ao verificar notificações:", error);
    pushButtonState(false);
  }
}

async function enablePush() {
  const button = $("enablePush");

  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    msg(
      "pushmsg",
      "Este navegador não oferece suporte a notificações push. Abra o app instalado pela Tela de Início no iPhone."
    );
    return;
  }

  if (!cfg.VAPID_PUBLIC_KEY) {
    msg(
      "pushmsg",
      "A configuração do servidor de notificações ainda não foi concluída."
    );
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
      msg(
        "pushmsg",
        "Permissão não concedida. Você pode alterar isso nos Ajustes do iPhone."
      );
      return;
    }

    const registration = await navigator.serviceWorker.ready;

    let subscription =
      await registration.pushManager.getSubscription();

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(
          cfg.VAPID_PUBLIC_KEY
        )
      });
    }

    const payload = subscription.toJSON();

    const { error } = await db
      .from("push_subscriptions")
      .upsert(
        {
          user_id: currentUser.id,
          endpoint: payload.endpoint,
          subscription: payload
        },
        { onConflict: "endpoint" }
      );

    if (error) throw error;

    msg("pushmsg", "Notificações ativadas neste iPhone.");

    pushButtonState(true);

  } catch (error) {
    console.error(error);

    msg(
      "pushmsg",
      "Não foi possível ativar: " +
      (error?.message || "erro desconhecido")
    );

  } finally {
    button.disabled = false;
  }
}

$("enablePush").onclick = enablePush;

/* =========================
   CONTROLES DE HORÁRIO
========================= */

// Os controles visuais serão conectados ao banco e à
// Edge Function na próxima etapa. Não ativar como se
// já estivessem controlando os envios reais.

[
  "notificationsMasterToggle",
  "morningToggle",
  "eveningToggle"
].forEach(id => {
  const button = $(id);

  if (!button) return;

  button.disabled = true;
  button.textContent = "Configuração na próxima etapa";
  button.setAttribute("aria-disabled", "true");
});

/* =========================
   INICIALIZAÇÃO
========================= */

async function init() {
  if (!db) {
    showApp(false);

    msg(
      "authmsg",
      "Antes de usar, configure o Supabase no arquivo config.js."
    );

    return;
  }

  const { data, error } = await db.auth.getSession();

  if (error) {
    msg("authmsg", error.message);
    return;
  }

  if (data.session) {
    currentUser = data.session.user;

    showApp(true);

    await load();
    await checkPushStatus();

  } else {
    showApp(false);
    pushButtonState(false);
  }

  db.auth.onAuthStateChange((_event, session) => {
    if (session) {
      currentUser = session.user;

      showApp(true);

      load().then(() => checkPushStatus());

    } else {
      currentUser = null;
      records = [];
      routes = [];
      selectedDayISO = null;

      showApp(false);
      pushButtonState(false);
    }
  });
}

if ("serviceWorker" in navigator) {
  navigator.serviceWorker
    .register("/sw.js")
    .catch(console.error);
}

init();
