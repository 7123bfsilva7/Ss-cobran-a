
/* =====================================================
   SS COBRANÇAS — APLICAÇÃO PRINCIPAL
===================================================== */

const cfg = window.SS_CONFIG || {};

const db = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY
  ? window.supabase.createClient(
      cfg.SUPABASE_URL,
      cfg.SUPABASE_ANON_KEY
    )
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

let selectedCalendarDate = localDate();

const brl = value =>
  Number(value || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL"
  });

function localDate(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

const today = () => localDate();

function dateBR(value) {
  if (!value) return "—";
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString("pt-BR");
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function msg(id, text) {
  const element = $(id);
  if (element) element.textContent = text;
}

function showElement(id, visible) {
  $(id)?.classList.toggle("hidden", !visible);
}

function monthDate(start, offset) {
  const [year, month, day] = start.split("-").map(Number);
  const first = new Date(year, month - 1 + offset, 1);
  const lastDay = new Date(
    first.getFullYear(),
    first.getMonth() + 1,
    0
  ).getDate();

  return [
    first.getFullYear(),
    String(first.getMonth() + 1).padStart(2, "0"),
    String(Math.min(day, lastDay)).padStart(2, "0")
  ].join("-");
}

function showApp(on) {
  showElement("auth", !on);
  showElement("app", on);
}

/* =====================================================
   AUTENTICAÇÃO
===================================================== */

async function auth(action) {
  if (!db) {
    msg("authmsg", "Configuração do Supabase não encontrada.");
    return;
  }

  const email = $("email")?.value.trim();
  const password = $("password")?.value;

  if (!email || !password) {
    msg("authmsg", "Informe seu e-mail e sua senha.");
    return;
  }

  msg("authmsg", "Aguarde...");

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
  if (!db) return;

  const { error } = await db.auth.signOut();

  if (error) {
    alert("Não foi possível sair: " + error.message);
    return;
  }

  currentUser = null;
  records = [];
  routes = [];
  showApp(false);
});

/* =====================================================
   PERFIL
===================================================== */

$("profileButton")?.addEventListener("click", () => {
  const panel = $("profilePanel");
  if (!panel) return;

  panel.classList.toggle("hidden");

  if (!panel.classList.contains("hidden")) {
    if ($("profileEmail")) {
      $("profileEmail").textContent = currentUser?.email || "";
    }

    if ($("profileName")) {
      $("profileName").value =
        currentUser?.user_metadata?.name || "";
    }
  }
});

$("saveProfile")?.addEventListener("click", async () => {
  if (!currentUser) return;

  const name = $("profileName")?.value.trim();

  const { data, error } = await db.auth.updateUser({
    data: { name }
  });

  if (error) {
    alert("Erro ao atualizar perfil: " + error.message);
    return;
  }

  currentUser = data.user;
  alert("Perfil atualizado.");
});

$("changePassword")?.addEventListener("click", async () => {
  const password = $("newPassword")?.value || "";

  if (password.length < 6) {
    alert("A nova senha precisa ter pelo menos 6 caracteres.");
    return;
  }

  const { error } = await db.auth.updateUser({ password });

  if (error) {
    alert("Erro ao alterar senha: " + error.message);
    return;
  }

  $("newPassword").value = "";
  alert("Senha alterada com sucesso.");
});

/* =====================================================
   DADOS E CARREGAMENTO
===================================================== */

async function load() {
  if (!db || !currentUser) return;

  msg("notificationmsg", "");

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
    alert("Erro ao carregar clientes: " + customersResult.error.message);
    return;
  }

  if (routesResult.error) {
    alert("Erro ao carregar rotas: " + routesResult.error.message);
    return;
  }

  records = customersResult.data || [];
  routes = routesResult.data || [];

  render();
  populateSelectors();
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

function getTotals(items) {
  const totals = {
    rebote: 0,
    received: 0,
    overdue: 0
  };

  items.forEach(item => {
    const amount = Number(item.amount || 0);

    if (item.status === "paid") {
      totals.received += amount;
    } else if (item.sale?.is_rebote) {
      totals.rebote += amount;
    } else if (item.due_date < today()) {
      totals.overdue += amount;
    }
  });

  return totals;
}

function installmentSituation(item) {
  if (item.status === "paid") return "Recebido";
  if (item.sale?.is_rebote) return "Rebote";
  if (item.due_date < today()) return "Vencido";
  return "Pendente";
}

function render() {
  renderSummary();
  renderToday();
  renderClients();
  renderNotes();
  renderRoutes();
  renderCalendar();
  renderCurrentDate();
}

function renderCurrentDate() {
  const element = $("currentDate");
  if (element) {
    element.textContent = new Date().toLocaleDateString("pt-BR", {
      weekday: "short",
      day: "2-digit",
      month: "short"
    });
  }
}

/* =====================================================
   RESUMO E INDICADORES
===================================================== */

function renderSummary() {
  const totals = getTotals(allInstallments());

  if ($("clientCount")) {
    $("clientCount").textContent = records.length;
  }

  if ($("reboteTotal")) {
    $("reboteTotal").textContent = brl(totals.rebote);
  }

  if ($("receivedTotal")) {
    $("receivedTotal").textContent = brl(totals.received);
  }

  if ($("overdueTotal")) {
    $("overdueTotal").textContent = brl(totals.overdue);
  }

  if ($("paidTotal")) {
    $("paidTotal").textContent = brl(totals.received);
  }

  if ($("openTotal")) {
    $("openTotal").textContent = brl(
      totals.rebote + totals.overdue
    );
  }

  const dueToday = allInstallments().filter(item =>
    item.status !== "paid" &&
    item.due_date === today()
  );

  const totalToday = dueToday.reduce(
    (sum, item) => sum + Number(item.amount),
    0
  );

  if ($("todayTotal")) {
    $("todayTotal").textContent = brl(totalToday);
  }

  if ($("todayCount")) {
    $("todayCount").textContent = dueToday.length;
  }
}

/* =====================================================
   COBRANÇAS DE HOJE — PÁGINA COMPLETA
===================================================== */

function ensureTodayPage() {
  let page = $("page-today");

  if (!page) {
    page = document.createElement("section");
    page.id = "page-today";
    page.className = "app-page hidden today-page";

    page.innerHTML = `
      <div class="page-heading">
        <button type="button" id="backFromToday" class="secondary-btn">
          ← Voltar
        </button>

        <h2>Cobranças de hoje</h2>

        <p>Notas com vencimento em ${dateBR(today())}</p>
      </div>

      <div class="summary-card today-summary">
        <span>Total a receber hoje</span>
        <strong id="todayPageTotal">R$ 0,00</strong>
        <small id="todayPageCount">0 notas</small>
      </div>

      <div id="todayPageList" class="list-container"></div>
    `;

    $("app")?.appendChild(page);

    $("backFromToday")?.addEventListener("click", () => {
      openPage("home");
    });
  }

  return page;
}

function renderToday() {
  ensureTodayPage();

  const container = $("todayPageList");
  if (!container) return;

  const items = allInstallments()
    .filter(item =>
      item.status !== "paid" &&
      item.due_date === today()
    )
    .sort((a, b) =>
      a.customer.name.localeCompare(b.customer.name)
    );

  const total = items.reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0
  );

  msg("todayPageTotal", brl(total));

  msg(
    "todayPageCount",
    `${items.length} ${items.length === 1 ? "nota" : "notas"}`
  );

  container.innerHTML = items.map(item => `
    <article class="client today-charge">
      <div class="client-heading">
        <h3>${esc(item.customer.name)}</h3>
        <strong>${brl(item.amount)}</strong>
      </div>

      <p>Parcela ${item.installment_number} de ${item.installment_count}</p>
      <p>Vencimento: ${dateBR(item.due_date)}</p>

      <span class="pill pending">A receber</span>

      <div class="today-actions">
        ${item.customer.phone ? `
          <a class="secondary-btn"
            target="_blank"
            rel="noopener"
            href="https://wa.me/55${String(item.customer.phone).replace(/\D/g, "")}">
            WhatsApp
          </a>
        ` : ""}

        <button type="button"
          data-pay="${item.id}"
          data-status="${item.status}">
          Marcar como recebida
        </button>
      </div>
    </article>
  `).join("") || `
    <div class="empty-state">
      <h3>Nenhuma cobrança para hoje</h3>
      <p>Você não tem notas pendentes com vencimento nesta data.</p>
    </div>
  `;

  container.querySelectorAll("[data-pay]").forEach(button => {
    button.addEventListener("click", () => togglePayment(button));
  });
}

$("openToday")?.addEventListener("click", () => {
  renderToday();
  openPage("today");
});

/* =====================================================
   CLIENTES
===================================================== */

function renderClients() {
  const container = $("clients");
  if (!container) return;

  const query = $("filter")?.value.trim().toLowerCase() || "";

  const filtered = records.filter(customer =>
    String(customer.name || "").toLowerCase().includes(query)
  );

  container.innerHTML = filtered.map(customer => {
    const customerItems = (customer.sales || []).flatMap(sale =>
      (sale.installments || []).map(item => ({
        ...item,
        sale
      }))
    );

    const route = routes.find(item =>
      item.id === customer.route_id
    );

    return `
      <article class="client">
        <div class="client-heading">
          <h3>${esc(customer.name)}</h3>

          ${customer.phone ? `
            <a target="_blank" rel="noopener"
              href="https://wa.me/55${String(customer.phone).replace(/\D/g, "")}">
              WhatsApp
            </a>
          ` : ""}
        </div>

        <p>Telefone: ${esc(customer.phone || "Não informado")}</p>
        <p>CPF: ${esc(customer.cpf || "Não informado")}</p>
        <p>Rota: ${esc(route?.name || "Sem rota")}</p>

        <button type="button"
          class="secondary-btn"
          data-customer-details="${customer.id}">
          Ver notas e situação
        </button>

        <div class="customer-installments">
          ${customerItems.length ? customerItems.map(item => `
            <div class="row">
              <div>
                <strong>${brl(item.amount)}</strong>
                <small>${dateBR(item.due_date)}</small>
                <small>${item.installment_number}/${item.installment_count}</small>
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
          `).join("") : "<p>Este cliente ainda não possui notas.</p>"}
        </div>
      </article>
    `;
  }).join("") || "<p>Nenhum cliente encontrado.</p>";

  container.querySelectorAll("[data-pay]").forEach(button => {
    button.addEventListener("click", () => togglePayment(button));
  });

  container.querySelectorAll("[data-customer-details]").forEach(button => {
    button.addEventListener("click", () => {
      showCustomerDetails(button.dataset.customerDetails);
    });
  });
}

function showCustomerDetails(id) {
  const customer = records.find(item => item.id === id);
  if (!customer) return;

  const items = (customer.sales || []).flatMap(sale =>
    (sale.installments || []).map(item => ({
      ...item,
      sale
    }))
  );

  const lines = items.map(item =>
    `${item.installment_number}/${item.installment_count} — ` +
    `${brl(item.amount)} — ${dateBR(item.due_date)} — ` +
    `${installmentSituation(item)}`
  );

  alert(
    `${customer.name}\n` +
    `Telefone: ${customer.phone || "Não informado"}\n` +
    `CPF: ${customer.cpf || "Não informado"}\n\n` +
    (lines.join("\n") || "Nenhuma nota cadastrada.")
  );
}

async function togglePayment(button) {
  const nextStatus = button.dataset.status === "paid"
    ? "pending"
    : "paid";

  button.disabled = true;

  const { error } = await db
    .from("installments")
    .update({ status: nextStatus })
    .eq("id", button.dataset.pay)
    .eq("user_id", currentUser.id);

  button.disabled = false;

  if (error) {
    alert("Erro ao atualizar parcela: " + error.message);
    return;
  }

  await load();
}

$("filter")?.addEventListener("input", renderClients);

/* =====================================================
   FORMULÁRIO DE CLIENTES
===================================================== */

$("showClientForm")?.addEventListener("click", () => {
  showElement("clientForm", true);
  populateSelectors();
});

$("cancelClientForm")?.addEventListener("click", () => {
  $("clientForm")?.reset();
  showElement("clientForm", false);
  msg("clientFormMessage", "");
});

function populateSelectors() {
  const routeSelect = $("clientRoute");

  if (routeSelect) {
    const selected = routeSelect.value;

    routeSelect.innerHTML =
      '<option value="">Selecione uma rota</option>' +
      routes.map(route => `
        <option value="${route.id}">${esc(route.name)}</option>
      `).join("");

    routeSelect.value = selected;
  }

  const customerSelect = $("noteCustomer");

  if (customerSelect) {
    const selected = customerSelect.value;

    customerSelect.innerHTML =
      '<option value="">Selecione um cliente</option>' +
      records.map(customer => `
        <option value="${customer.id}">${esc(customer.name)}</option>
      `).join("");

    customerSelect.value = selected;
  }
}

$("clientForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser) return;

  const data = {
    name: $("clientName")?.value.trim(),
    phone: $("clientPhone")?.value.trim(),
    cpf: $("clientCpf")?.value.trim(),
    route_id: $("clientRoute")?.value,
    notes: $("clientNotes")?.value.trim()
  };

  if (!data.name) {
    msg("clientFormMessage", "Informe o nome do cliente.");
    return;
  }

  if (!data.route_id) {
    msg("clientFormMessage", "Selecione uma rota.");
    return;
  }

  msg("clientFormMessage", "Salvando cliente...");

  const { error } = await db.from("customers").insert({
    user_id: currentUser.id,
    name: data.name,
    phone: data.phone || null,
    cpf: data.cpf || null,
    route_id: data.route_id,
    notes: data.notes || null
  });

  if (error) {
    msg("clientFormMessage", "Erro: " + error.message);
    return;
  }

  $("clientForm").reset();
  showElement("clientForm", false);
  msg("clientFormMessage", "");
  await load();
});

/* =====================================================
   NOTAS
===================================================== */

function renderNotes() {
  const container = $("notesList");
  if (!container) return;

  const query = $("noteSearch")?.value.trim().toLowerCase() || "";

  const items = allInstallments()
    .filter(item =>
      item.customer.name.toLowerCase().includes(query)
    )
    .sort((a, b) =>
      a.due_date.localeCompare(b.due_date)
    );

  container.innerHTML = items.map(item => `
    <article class="client">
      <div class="client-heading">
        <h3>${esc(item.customer.name)}</h3>
        <strong>${brl(item.amount)}</strong>
      </div>

      <p>Vencimento: ${dateBR(item.due_date)}</p>
      <p>Parcela ${item.installment_number} de ${item.installment_count}</p>

      <span class="pill ${item.status === "paid" ? "paid" : "pending"}">
        ${installmentSituation(item)}
      </span>

      <button type="button"
        data-pay="${item.id}"
        data-status="${item.status}">
        ${item.status === "paid" ? "Desfazer recebimento" : "Marcar como recebida"}
      </button>
    </article>
  `).join("") || "<p>Nenhuma nota encontrada.</p>";

  container.querySelectorAll("[data-pay]").forEach(button => {
    button.addEventListener("click", () => togglePayment(button));
  });
}

$("noteSearch")?.addEventListener("input", renderNotes);

$("showNoteForm")?.addEventListener("click", () => {
  populateSelectors();
  showElement("noteForm", true);
});

$("cancelNoteForm")?.addEventListener("click", () => {
  $("noteForm")?.reset();
  updateNotePreview();
  showElement("noteForm", false);
  msg("noteFormMessage", "");
});

function updateNotePreview() {
  const amount = Number($("noteAmount")?.value || 0);
  const count = Number($("noteCount")?.value || 1);

  const value = count > 0 ? amount / count : 0;

  if ($("noteInstallmentValue")) {
    $("noteInstallmentValue").textContent = brl(value);
  }
}

$("noteAmount")?.addEventListener("input", updateNotePreview);
$("noteCount")?.addEventListener("change", updateNotePreview);

$("noteForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  if (!currentUser) return;

  const customerId = $("noteCustomer")?.value;
  const amount = Number($("noteAmount")?.value);
  const count = Number($("noteCount")?.value || 1);
  const firstDue = $("noteFirstDue")?.value;
  const isRebote = Boolean($("noteRebote")?.checked);

  if (!customerId) {
    msg("noteFormMessage", "Selecione um cliente.");
    return;
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    msg("noteFormMessage", "Informe um valor válido.");
    return;
  }

  if (!Number.isInteger(count) || count < 1 || count > 60) {
    msg("noteFormMessage", "Quantidade de parcelas inválida.");
    return;
  }

  if (!firstDue) {
    msg("noteFormMessage", "Informe o vencimento.");
    return;
  }

  msg("noteFormMessage", "Salvando nota...");

  const { data: sale, error: saleError } = await db
    .from("sales")
    .insert({
      user_id: currentUser.id,
      customer_id: customerId,
      total_amount: amount,
      installment_count: count,
      is_rebote: isRebote
    })
    .select()
    .single();

  if (saleError) {
    msg("noteFormMessage", "Erro ao criar nota: " + saleError.message);
    return;
  }

  const totalCents = Math.round(amount * 100);
  const baseCents = Math.floor(totalCents / count);
  const remainder = totalCents - baseCents * count;

  const rows = Array.from({ length: count }, (_, index) => ({
    user_id: currentUser.id,
    sale_id: sale.id,
    installment_number: index + 1,
    installment_count: count,
    amount: (
      baseCents + (index === count - 1 ? remainder : 0)
    ) / 100,
    due_date: monthDate(firstDue, index),
    status: "pending"
  }));

  const { error: installmentError } = await db
    .from("installments")
    .insert(rows);

  if (installmentError) {
    msg(
      "noteFormMessage",
      "A nota foi criada, mas houve erro ao salvar as parcelas: " +
      installmentError.message
    );
    return;
  }

  $("noteForm").reset();
  updateNotePreview();
  showElement("noteForm", false);
  msg("noteFormMessage", "");

  await load();
});

/* =====================================================
   ROTAS
===================================================== */

function renderRoutes() {
  const container = $("routesList");
  if (!container) return;

  container.innerHTML = routes.map(route => {
    const customersInRoute = records.filter(customer =>
      customer.route_id === route.id
    );

    const customerIds = new Set(
      customersInRoute.map(customer => customer.id)
    );

    const items = allInstallments().filter(item =>
      customerIds.has(item.customer.id)
    );

    const totals = getTotals(items);

    return `
      <article class="client">
        <h3>${esc(route.name)}</h3>
        <p>${customersInRoute.length} clientes</p>

        <div class="summary-grid">
          <div class="summary-card">
            <span>Rebotes</span>
            <strong>${brl(totals.rebote)}</strong>
          </div>

          <div class="summary-card">
            <span>Recebidos</span>
            <strong>${brl(totals.received)}</strong>
          </div>

          <div class="summary-card">
            <span>Vencidos</span>
            <strong>${brl(totals.overdue)}</strong>
          </div>
        </div>
      </article>
    `;
  }).join("") || "<p>Nenhuma rota cadastrada.</p>";
}

$("showRouteForm")?.addEventListener("click", () => {
  showElement("routeForm", true);
});

$("cancelRouteForm")?.addEventListener("click", () => {
  $("routeForm")?.reset();
  showElement("routeForm", false);
  msg("routeFormMessage", "");
});

$("routeForm")?.addEventListener("submit", async event => {
  event.preventDefault();

  const name = $("routeName")?.value.trim();

  if (!name) {
    msg("routeFormMessage", "Informe o nome da rota.");
    return;
  }

  msg("routeFormMessage", "Salvando rota...");

  const { error } = await db.from("routes").insert({
    user_id: currentUser.id,
    name
  });

  if (error) {
    msg("routeFormMessage", "Erro: " + error.message);
    return;
  }

  $("routeForm").reset();
  showElement("routeForm", false);
  msg("routeFormMessage", "");
  await load();
});

/* =====================================================
   CALENDÁRIO SEMANAL — RESUMO ABAIXO
===================================================== */

function renderCalendar() {
  const container = $("calendar");
  if (!container) return;

  const current = new Date();
  const sunday = new Date(current);
  sunday.setDate(current.getDate() - current.getDay());

  const names = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

  container.innerHTML = names.map((name, index) => {
    const date = new Date(sunday);
    date.setDate(sunday.getDate() + index);

    const dateKey = localDate(date);

    const items = allInstallments().filter(item =>
      item.status !== "paid" &&
      item.due_date === dateKey
    );

    const total = items.reduce(
      (sum, item) => sum + Number(item.amount || 0),
      0
    );

    return `
      <button type="button"
        class="calendar-day ${selectedCalendarDate === dateKey ? "selected" : ""}"
        data-calendar-date="${dateKey}">

        <small>${name}</small>
        <strong>${date.getDate()}</strong>

        ${items.length ? '<span class="calendar-dot"></span>' : ""}

        <small>${brl(total)}</small>
      </button>
    `;
  }).join("");

  container.querySelectorAll("[data-calendar-date]").forEach(button => {
    button.addEventListener("click", () => {
      showCalendarDay(button.dataset.calendarDate);
    });
  });

  showCalendarDay(selectedCalendarDate, false);
}

function showCalendarDay(date, updateButtons = true) {
  selectedCalendarDate = date;

  const container = $("calendar");
  if (!container) return;

  if (updateButtons) {
    container.querySelectorAll("[data-calendar-date]").forEach(button => {
      button.classList.toggle(
        "selected",
        button.dataset.calendarDate === date
      );
    });
  }

  let summary = $("calendarSelection");

  if (!summary) {
    summary = document.createElement("div");
    summary.id = "calendarSelection";
    summary.className = "calendar-selection";

    container.insertAdjacentElement("afterend", summary);
  }

  const items = allInstallments().filter(item =>
    item.status !== "paid" &&
    item.due_date === date
  );

  const total = items.reduce(
    (sum, item) => sum + Number(item.amount || 0),
    0
  );

  summary.innerHTML = `
    <div class="calendar-selection-heading">
      <div>
        <small>Vencimentos em ${dateBR(date)}</small>
        <strong>${brl(total)}</strong>
        <span>${items.length} ${items.length === 1 ? "nota pendente" : "notas pendentes"}</span>
      </div>
    </div>
    <div class="list-container calendar-charge-list">
      ${items.map(item => `
        <article class="client calendar-charge">
          <div class="client-heading">
            <h3>${esc(item.customer.name)}</h3>
            <strong>${brl(item.amount)}</strong>
          </div>
          <p>Parcela ${item.installment_number} de ${item.installment_count}</p>
          ${item.customer.phone ? `
            <a class="secondary-btn" target="_blank" rel="noopener"
              href="https://wa.me/55${String(item.customer.phone).replace(/\\D/g, "")}">
              WhatsApp
            </a>
          ` : ""}
          <button type="button" data-pay="${item.id}" data-status="${item.status}">
            Marcar como recebida
          </button>
        </article>
      `).join("") || `
        <div class="empty-state">
          <p>Nenhuma cobrança pendente nesta data.</p>
        </div>
      `}
    </div>
  `;
  summary.querySelectorAll("[data-pay]").forEach(button => {
    button.addEventListener("click", () => togglePayment(button));
  });
}

/* =====================================================
   NAVEGAÇÃO
===================================================== */

function openPage(page) {
  if (page === "today") {
    ensureTodayPage();
    renderToday();
  }

  document.querySelectorAll(".app-page").forEach(section => {
    section.classList.toggle(
      "hidden",
      section.id !== `page-${page}`
    );
  });

  document.querySelectorAll("[data-page]").forEach(button => {
    button.classList.toggle(
      "active",
      button.dataset.page === page
    );
  });

  showElement("profilePanel", false);

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

document.querySelectorAll("[data-page]").forEach(button => {
  button.addEventListener("click", () => {
    openPage(button.dataset.page);
  });
});

/* =====================================================
   NOTIFICAÇÕES — PREFERÊNCIAS EXISTENTES
===================================================== */

function renderNotificationPreferences() {
  const settings = [
    ["notificationsMasterToggle", "general_enabled"],
    ["morningToggle", "morning_enabled"],
    ["eveningToggle", "evening_enabled"]
  ];

  settings.forEach(([id, field]) => {
    const button = $(id);
    if (!button) return;

    const enabled = Boolean(notificationPreferences[field]);

    button.classList.toggle("active", enabled);
    button.setAttribute("aria-pressed", String(enabled));

    button.textContent = enabled ? "Ligado" : "Desligado";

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
      }, {
        onConflict: "user_id",
        ignoreDuplicates: true
      });

    if (insertError) {
      console.error("Erro ao inicializar preferências:", insertError);
    }
  }

  renderNotificationPreferences();
}

async function saveNotificationPreference(field) {
  if (!db || !currentUser) return;

  const buttons = [
    "notificationsMasterToggle",
    "morningToggle",
    "eveningToggle"
  ];

  buttons.forEach(id => {
    if ($(id)) $(id).disabled = true;
  });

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
  } else {
    notificationPreferences = next;
    msg("notificationmsg", "Preferências salvas.");
  }

  renderNotificationPreferences();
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
   WEB PUSH — PRESERVADO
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

  if (
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window)
  ) {
    msg(
      "pushmsg",
      "Este navegador não oferece suporte a notificações push."
    );
    return;
  }

  if (!cfg.VAPID_PUBLIC_KEY) {
    msg("pushmsg", "A chave pública VAPID não está configurada.");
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
      msg(
        "pushmsg",
        "Permissão não concedida. Confira os Ajustes do iPhone."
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
    msg(
      "authmsg",
      "Configuração do Supabase não encontrada. Confira o config.js."
    );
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

      setTimeout(() => load(), 0);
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
