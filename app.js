
/* =====================================================
   SS COBRANÇAS — APLICAÇÃO PRINCIPAL
===================================================== */

const cfg = window.SS_CONFIG || {};

const db = cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY
  ? window.supabase.createClient(
      cfg.SUPABASE_URL,
      cfg.SUPABASE_ANON_KEY,
      { auth: { experimental: { passkey: true } } }
    )
  : null;

const $ = id => document.getElementById(id);

let currentUser = null;
let records = [];
let routes = [];
let selectedNotesFilter = "rebote";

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

function supportsPasskeys() {
  return window.isSecureContext && !!window.PublicKeyCredential &&
    !!navigator.credentials?.create && !!navigator.credentials?.get;
}

$("passkeyLogin")?.addEventListener("click", async () => {
  if (!db) return msg("authmsg", "Configuração do Supabase não encontrada.");
  if (!supportsPasskeys()) {
    return msg("authmsg", "Este navegador não oferece suporte a Passkeys. Entre com e-mail e senha.");
  }

  const button = $("passkeyLogin");
  button.disabled = true;
  msg("authmsg", "Aguardando confirmação do Face ID...");

  try {
    const { data, error } = await db.auth.signInWithPasskey();
    if (error) throw error;
    currentUser = data.user;
    showApp(true);
    await load();
  } catch (error) {
    console.error("Erro ao entrar com Passkey:", error);
    msg("authmsg", error.name === "NotAllowedError"
      ? "Autenticação cancelada ou não concluída. Você pode entrar com e-mail e senha."
      : `Não foi possível entrar com Face ID: ${error.message || "tente novamente"}`);
  } finally {
    button.disabled = false;
  }
});

$("registerPasskey")?.addEventListener("click", async () => {
  if (!db || !currentUser) return;
  if (!supportsPasskeys()) {
    return msg("passkeyProfileMsg", "Este navegador não oferece suporte a Passkeys. Abra o app pelo Safari no iPhone.");
  }

  const button = $("registerPasskey");
  button.disabled = true;
  msg("passkeyProfileMsg", "Preparando cadastro da chave de acesso...");

  try {
    const { data, error } = await db.auth.registerPasskey();
    if (error) throw error;
    msg("passkeyProfileMsg", "Face ID cadastrado com sucesso neste iPhone. Na próxima vez que precisar entrar, use Entrar com Face ID.");
    button.textContent = "Face ID ativado";
  } catch (error) {
    console.error("Erro ao cadastrar Passkey:", error);
    msg("passkeyProfileMsg", error.name === "NotAllowedError"
      ? "Cadastro cancelado. Tente novamente."
      : `Não foi possível cadastrar: ${error.message || "tente novamente"}`);
  } finally {
    button.disabled = false;
  }
});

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

function renderProfile() {
  if (!currentUser) return;
  $("profileEmail").textContent = currentUser.email || "";
  $("profileName").value = currentUser.user_metadata?.name || "";
  const avatar = currentUser.user_metadata?.avatar_url || "";
  const image = $("profileAvatar");
  const fallback = $("profileAvatarFallback");
  if (image && fallback) {
    if (avatar) {
      image.src = avatar;
      image.classList.remove("hidden");
      fallback.classList.add("hidden");
    } else {
      image.removeAttribute("src");
      image.classList.add("hidden");
      fallback.textContent = (currentUser.user_metadata?.name || currentUser.email || "SS").slice(0, 2).toUpperCase();
      fallback.classList.remove("hidden");
    }
  }
}

$("profileButton")?.addEventListener("click", () => {
  renderProfile();
  openPage("profile");
});

let pendingProfileAvatar = "";

$("profilePhotoInput")?.addEventListener("change", async event => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    msg("passkeyProfileMsg", "Escolha um arquivo de imagem.");
    return;
  }

  try {
    const source = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    const image = new Image();
    image.src = source;
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
    });

    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    const crop = Math.min(image.width, image.height);
    const sx = (image.width - crop) / 2;
    const sy = (image.height - crop) / 2;
    context.drawImage(image, sx, sy, crop, crop, 0, 0, size, size);
    pendingProfileAvatar = canvas.toDataURL("image/jpeg", 0.68);

    $("profileAvatar").src = pendingProfileAvatar;
    $("profileAvatar").classList.remove("hidden");
    $("profileAvatarFallback").classList.add("hidden");
    msg("passkeyProfileMsg", "Foto selecionada. Toque em Salvar perfil para guardar.");
  } catch (error) {
    console.error("Erro ao preparar foto:", error);
    msg("passkeyProfileMsg", "Não foi possível abrir essa imagem. Tente outra foto.");
  }
});

$("saveProfile")?.addEventListener("click", async () => {
  if (!currentUser) return;
  const name = $("profileName")?.value.trim() || "";
  const metadata = { name };
  if (pendingProfileAvatar) metadata.avatar_url = pendingProfileAvatar;

  const button = $("saveProfile");
  button.disabled = true;
  msg("passkeyProfileMsg", "Salvando perfil...");

  const { data, error } = await db.auth.updateUser({ data: metadata });
  button.disabled = false;

  if (error) {
    msg("passkeyProfileMsg", "Erro ao salvar perfil: " + error.message);
    return;
  }

  currentUser = data.user;
  pendingProfileAvatar = "";
  renderProfile();
  msg("passkeyProfileMsg", "Perfil atualizado com sucesso.");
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
    } else if (item.due_date < today()) {
      totals.overdue += amount;
    } else {
      // Pendentes e rebotes ficam na mesma categoria: Rebotes.
      totals.rebote += amount;
    }
  });

  return totals;
}

function installmentSituation(item) {
  if (item.status === "paid") return "Recebido";
  if (item.due_date < today()) return "Vencido";
  // Não existe mais uma categoria separada para notas pendentes.
  return "Rebote";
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

        <div class="customer-actions">
        <button type="button"
          class="secondary-btn"
          data-customer-details="${customer.id}">
          Ver notas e situação
        </button>
        <button type="button"
          class="secondary-btn"
          data-promissory="${customer.id}">
          Gerar nota promissória
        </button>
        <button type="button"
          class="secondary-btn"
          data-thermal-receipt="${customer.id}">
          Recibo térmico 58 mm
        </button>
      </div>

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

  container.querySelectorAll("[data-promissory]").forEach(button => {
    button.addEventListener("click", () => {
      generateCustomerPromissoryNote(button.dataset.promissory);
    });
  });

  container.querySelectorAll("[data-thermal-receipt]").forEach(button => {
    button.addEventListener("click", () => {
      generateThermalReceipt(button.dataset.thermalReceipt);
    });
  });
}

function generateCustomerPromissoryNote(customerId) {
  const customer = records.find(item => item.id === customerId);
  if (!customer) return;
  const installments = (customer.sales || []).flatMap(sale => (sale.installments || []).map(item => ({ ...item, sale })));
  if (!installments.length) {
    alert("Este cliente ainda não possui notas cadastradas para gerar o documento.");
    return;
  }
  const total = installments.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const dueDates = installments.map(item => item.due_date).filter(Boolean).sort();
  const dueDate = dueDates[dueDates.length - 1];
  const issued = today();
  const cnpj = "46.983.352/0001-05";
  const creditor = "Bruno Henrique Alves da Silva Filho";
  const paymentPlace = "Santo Antônio do Monte - MG";
  const signedAt = new Date();
  const signatureDateTime = signedAt.toLocaleString("pt-BR");
  const documentId = "SS-PROM-" + signedAt.getTime().toString(36).toUpperCase();
  const safeName = String(customer.name || "cliente").toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-");
  const fileName = "promissoria-assinada-" + safeName + ".pdf";

  const pdfWindow = window.open("", "_blank");
  if (!pdfWindow) {
    alert("O navegador bloqueou a abertura. Permita pop-ups para o SS Cobranças e tente novamente.");
    return;
  }
  pdfWindow.document.open();
  pdfWindow.document.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Assinatura da promissória</title><style>*{box-sizing:border-box}body{margin:0;padding:18px;background:#f2f2f2;color:#111;font-family:Arial,sans-serif}main{max-width:480px;margin:0 auto;background:#fff;padding:18px;border-radius:12px}h2{font-size:20px;margin:0 0 8px}p{font-size:14px;line-height:1.45}.summary{background:#f4f1fa;padding:12px;border-radius:9px;margin:14px 0}canvas{display:block;width:100%;height:180px;border:2px dashed #888;border-radius:8px;background:#fff;touch-action:none}label{display:flex;gap:9px;align-items:flex-start;font-size:13px;line-height:1.4;margin:14px 0}input{width:19px;height:19px;flex:0 0 auto}.actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px}button,a{display:block;border:0;border-radius:8px;padding:14px;text-align:center;font-size:14px;font-weight:700;text-decoration:none;background:#5423a8;color:#fff}button.secondary{background:#e8e8e8;color:#222}button:disabled{opacity:.45}small{color:#555;line-height:1.4}</style></head><body><main><h2>Assinatura da nota promissória</h2><p>Peça ao cliente para conferir os dados e assinar no espaço abaixo, usando o dedo.</p><div class="summary"><strong>' + esc(customer.name || "Cliente") + '</strong><br>Valor total: <strong>' + brl(total) + '</strong><br>Vencimento final: <strong>' + dateBR(dueDate) + '</strong><br>Credor: ' + esc(creditor) + '</div><canvas id="signature" aria-label="Campo para assinatura"></canvas><div class="actions"><button class="secondary" id="clearSignature" type="button">Limpar assinatura</button><button id="confirmSignature" type="button" disabled>Gerar promissória assinada</button></div><label><input id="consent" type="checkbox"><span>Declaro que conferi os dados, reconheço o compromisso financeiro descrito nesta promissória e concordo em assiná-la eletronicamente.</span></label><small>A assinatura será inserida como imagem no PDF, junto da data e hora. A assinatura desenhada não é, por si só, certificação digital nem garante automaticamente validade jurídica. Guarde o PDF original e o histórico do envio ao cliente.</small><div id="status" role="status"></div></main><script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"><\/script></body></html>');
  pdfWindow.document.close();

  const canvas = pdfWindow.document.getElementById("signature");
  const ctx = canvas.getContext("2d");
  const consent = pdfWindow.document.getElementById("consent");
  const confirmButton = pdfWindow.document.getElementById("confirmSignature");
  const status = pdfWindow.document.getElementById("status");
  let drawing = false;
  let hasSignature = false;
  const resizeCanvas = () => {
    const rect = canvas.getBoundingClientRect();
    const ratio = pdfWindow.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111";
  };
  resizeCanvas();
  const point = event => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  canvas.addEventListener("pointerdown", event => {
    event.preventDefault();
    drawing = true;
    canvas.setPointerCapture?.(event.pointerId);
    const p = point(event);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  });
  canvas.addEventListener("pointermove", event => {
    if (!drawing) return;
    event.preventDefault();
    const p = point(event);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    hasSignature = true;
    confirmButton.disabled = !(hasSignature && consent.checked);
  });
  const stopDrawing = () => { drawing = false; };
  canvas.addEventListener("pointerup", stopDrawing);
  canvas.addEventListener("pointercancel", stopDrawing);
  pdfWindow.document.getElementById("clearSignature").addEventListener("click", () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    hasSignature = false;
    confirmButton.disabled = true;
  });
  consent.addEventListener("change", () => {
    confirmButton.disabled = !(hasSignature && consent.checked);
  });

  const generate = signatureData => {
    try {
      const jsPDF = pdfWindow.jspdf?.jsPDF;
      if (!jsPDF) throw new Error("A biblioteca de PDF não carregou. Verifique sua conexão.");
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 15;
      const width = pageWidth - margin * 2;
      const inner = width - 14;
      const left = margin + 7;
      let y = 20;
      const line = (text, x, yy, size=8.5, style="normal") => {
        doc.setFont("helvetica", style);
        doc.setFontSize(size);
        doc.setTextColor(25,25,25);
        doc.text(String(text), x, yy);
      };

      // Documento compacto em página única: dados pessoais e vencimento lado a lado.
      doc.setDrawColor(35,35,35);
      doc.setLineWidth(0.45);
      doc.rect(margin, 12, width, pageHeight - 24);
      doc.setFont("helvetica","bold");
      doc.setFontSize(15);
      doc.text("NOTA PROMISSORIA", pageWidth/2, y, {align:"center"});
      y += 6;
      doc.setFont("helvetica","normal");
      doc.setFontSize(8);
      doc.text("Documento particular de compromisso de pagamento", pageWidth/2, y, {align:"center"});
      y += 9;

      doc.setFillColor(245,242,249);
      doc.roundedRect(left, y-4, inner, 12, 1.5, 1.5, "F");
      line("VALOR TOTAL: " + brl(total), left+3, y+1, 10, "bold");
      line("Vencimento final: " + dateBR(dueDate), pageWidth-margin-7, y+1, 8.5, "normal");
      y += 15;

      const gap = 5;
      const colW = (inner-gap)/2;
      const boxY = y-4;
      doc.setDrawColor(190,190,190);
      doc.roundedRect(left,boxY,colW,32,1.5,1.5,"S");
      doc.roundedRect(left+colW+gap,boxY,colW,32,1.5,1.5,"S");
      line("EMITENTE (CLIENTE)",left+3,y+2,8.5,"bold");
      line("Nome: " + String(customer.name || "—"),left+3,y+8,7.8);
      line("CPF: " + String(customer.cpf || "Não informado"),left+3,y+14,7.8);
      line("Telefone: " + String(customer.phone || "Não informado"),left+3,y+20,7.8);
      line("VENCIMENTO E PAGAMENTO",left+colW+gap+3,y+2,8.5,"bold");
      line("Vencimento: " + dateBR(dueDate),left+colW+gap+3,y+8,7.8);
      line("Local: " + paymentPlace,left+colW+gap+3,y+14,7.8);
      line("Emissão: " + dateBR(issued),left+colW+gap+3,y+20,7.8);
      y += 36;

      const payH=22;
      doc.setFillColor(242,237,250);
      doc.setDrawColor(105,65,155);
      doc.roundedRect(left,y-3,inner,payH,1.5,1.5,"FD");
      line("INFORMAÇÕES PARA PAGAMENTO",left+3,y+2,8.2,"bold");
      line("PIX (telefone): 37 99870-9378   |   Caixa ou casa lotérica",left+3,y+8,8);
      line("Agência: 2743   |   Conta corrente: 575314813-8",left+3,y+14,8);
      y += payH+4;

      line("PARCELAS",left,y,8.5,"bold");
      y += 4;
      installments.sort((a,b)=>String(a.due_date).localeCompare(String(b.due_date)));
      const half=Math.ceil(installments.length/2);
      const colGap=6;
      const listW=(inner-colGap)/2;
      const rowsLeft=installments.slice(0,half);
      const rowsRight=installments.slice(half);
      const maxRows=Math.max(rowsLeft.length,rowsRight.length);
      const availableForRows=pageHeight-25-y-48;
      const rowH=Math.max(3.5,Math.min(5.2,availableForRows/Math.max(1,maxRows)));
      const fontSize=Math.max(6.5,Math.min(8,rowH*1.48));
      const drawRows=(rows,x)=>{
        rows.forEach((item,index)=>{
          const yy=y+index*rowH;
          const label="Parc. "+item.installment_number+"/"+item.installment_count+"  "+brl(item.amount)+"  "+dateBR(item.due_date);
          line(label,x,yy+rowH*0.72,fontSize);
          if(index<rows.length-1){
            doc.setDrawColor(225,225,225);
            doc.setLineWidth(0.15);
            doc.line(x,yy+rowH,x+listW,yy+rowH);
          }
        });
      };
      drawRows(rowsLeft,left);
      drawRows(rowsRight,left+listW+colGap);
      y += maxRows*rowH+5;

      // Bloco final compacto, mantendo assinatura, identificação e credor na mesma página.
      line("DECLARAÇÃO DE COMPROMISSO E CONCORDÂNCIA",left,y,8.2,"bold");
      y += 4.5;
      doc.setFont("helvetica","normal");
      doc.setFontSize(7.2);
      const declaration="Declaro que conferi os dados e reconheço o valor e as parcelas descritos como compromisso financeiro, comprometendo-me a realizar os pagamentos nos vencimentos indicados.";
      const declarationLines=doc.splitTextToSize(declaration,inner);
      doc.text(declarationLines,left,y);
      y += declarationLines.length*3.2+3;

      line("COMPROMISSO COM OS VENCIMENTOS E ATRASOS",left,y,8.2,"bold");
      y += 4.2;
      doc.setFont("helvetica","normal");
      doc.setFontSize(7.2);
      const latePaymentClause="O emitente assume o compromisso de pagar cada parcela integralmente e até a respectiva data de vencimento. O atraso no pagamento não cancela nem reduz a obrigação: o valor vencido continuará devido até sua regularização. Em caso de dificuldade para pagar no prazo, o emitente deverá comunicar o credor imediatamente e buscar a regularização. Eventuais encargos por atraso somente poderão ser cobrados quando previamente ajustados e dentro dos limites legais.";
      const latePaymentLines=doc.splitTextToSize(latePaymentClause,inner);
      doc.setFillColor(248,246,251);
      doc.setDrawColor(190,175,210);
      const clauseHeight=latePaymentLines.length*3.15+5;
      doc.roundedRect(left,y-3,inner,clauseHeight,1.2,1.2,"FD");
      doc.setTextColor(35,35,35);
      doc.text(latePaymentLines,left+2.5,y+1);
      y += clauseHeight+2;

      line("ASSINATURA DO EMITENTE",pageWidth/2,y,7.8,"bold");
      y += 2;
      doc.addImage(signatureData,"PNG",pageWidth/2-25,y,50,14);
      y += 16;
      doc.setDrawColor(80,80,80);
      doc.line(left+25,y,pageWidth-margin-25,y);
      y += 4;
      line("Assinado por: "+String(customer.name||"Cliente"),left,y,7.2);
      line("Data e hora: "+signatureDateTime,left+inner*0.52,y,7.2);
      y += 4;
      line("Identificador: "+documentId,left,y,7.2);
      y += 5;
      line("CREDOR: "+creditor,left,y,7.8,"bold");
      y += 4;
      line("CNPJ: "+cnpj,left,y,7.2);
      y += 4;
      doc.setFont("helvetica","normal");
      doc.setFontSize(6.2);
      doc.setTextColor(90,90,90);
      const disclaimer="Modelo particular de compromisso de pagamento. A assinatura desenhada é inserida como imagem e não corresponde, por si só, a certificado digital ou garantia automática de validade jurídica. Este documento não é cupom fiscal nem comprovante de quitação.";
      const note=doc.splitTextToSize(disclaimer,inner);
      doc.text(note,left,Math.min(y,pageHeight-15-note.length*2.6));

      const blob = doc.output("blob");
      const url = pdfWindow.URL.createObjectURL(blob);
      const actions = pdfWindow.document.createElement("div");
      actions.className = "actions";
      actions.style.cssText = "display:grid;gap:10px;margin-top:14px";
      const openLink = pdfWindow.document.createElement("a");
      openLink.href = url; openLink.target = "_blank"; openLink.download = fileName;
      openLink.textContent = "Abrir promissória PDF";
      openLink.style.cssText = "display:block;padding:15px;background:#111;color:#fff;text-align:center;text-decoration:none;font-weight:bold";
      const shareButton = pdfWindow.document.createElement("button");
      shareButton.type = "button"; shareButton.textContent = "Compartilhar / WhatsApp";
      shareButton.style.cssText = "display:block;padding:15px;background:#5423a8;color:#fff;border:0;font-weight:bold";
      actions.append(openLink, shareButton);
      pdfWindow.document.querySelector("main").appendChild(actions);
      shareButton.addEventListener("click", async () => {
        try {
          const file = new File([blob], fileName, { type: "application/pdf" });
          if (pdfWindow.navigator.share && (!pdfWindow.navigator.canShare || pdfWindow.navigator.canShare({ files: [file] }))) {
            await pdfWindow.navigator.share({ files: [file], title: "Promissória assinada - SS Variedades" });
          } else {
            status.textContent = "Compartilhamento de arquivo não disponível neste navegador. Abra o PDF e use Compartilhar > WhatsApp.";
            pdfWindow.location.href = url;
          }
        } catch (error) {
          if (error.name !== "AbortError") status.textContent = "Não foi possível compartilhar. Abra o PDF e use o menu Compartilhar.";
        }
      });
      status.textContent = "Promissória assinada pronta. Use Compartilhar / WhatsApp para enviar a via digital ao cliente.";
      canvas.style.display = "none";
      pdfWindow.document.getElementById("clearSignature").style.display = "none";
      confirmButton.style.display = "none";
      consent.parentElement.style.display = "none";
    } catch (error) {
      console.error("Erro ao gerar nota promissória:", error);
      status.textContent = "Não foi possível gerar o PDF: " + error.message;
    }
  };

  confirmButton.addEventListener("click", () => {
    if (!hasSignature || !consent.checked) return;
    confirmButton.disabled = true;
    status.textContent = "Gerando promissória assinada…";
    const signatureData = canvas.toDataURL("image/png");
    const started = Date.now();
    const wait = () => {
      if (pdfWindow.jspdf?.jsPDF) return generate(signatureData);
      if (Date.now() - started > 12000) {
        confirmButton.disabled = false;
        status.textContent = "Falha ao carregar o gerador de PDF. Verifique a conexão.";
        return;
      }
      pdfWindow.setTimeout(wait, 200);
    };
    wait();
  });
}



/* =====================================================
   IMPRESSÃO TÉRMICA VIA PRACTIPRINT — 58 MM
===================================================== */
async function sendThermalReceiptToPractiPrint({
  customer, installments, total, dueDate, issued,
  signatureDateTime, documentId, signatureData, status
}) {
  if (!db || !currentUser) throw new Error("Entre novamente no aplicativo para imprimir.");
  if (!db.storage) throw new Error("O armazenamento do Supabase não está disponível.");

  const width = 384;
  const padding = 24;
  const contentWidth = width - padding * 2;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const rows = [];
  const add = (text, size = 19, bold = false, align = "left", gap = 8) => {
    ctx.font = `${bold ? "bold " : ""}${size}px Arial`;
    const words = String(text ?? "").split(/\s+/);
    let line = "";
    const lines = [];
    for (const word of words) {
      const test = line ? line + " " + word : word;
      if (ctx.measureText(test).width > contentWidth && line) {
        lines.push(line);
        line = word;
      } else line = test;
    }
    if (line) lines.push(line);
    lines.forEach(value => rows.push({ value, size, bold, align, gap: 2 }));
    rows.push({ spacer: gap });
  };
  const rule = () => { rows.push({ rule: true, spacer: 12 }); };
  add("SS VARIEDADES", 27, true, "center", 4);
  add("RECIBO DE COMPROMISSO", 18, true, "center", 1);
  add("DE PAGAMENTO", 18, true, "center", 12);
  rule();
  add("CLIENTE: " + (customer.name || "—"), 18, true);
  add("CPF: " + (customer.cpf || "Não informado"), 17);
  add("TELEFONE: " + (customer.phone || "Não informado"), 17,  false, "left", 10);
  rule();
  add("VALOR TOTAL: " + brl(total), 19, true);
  add("VENCIMENTO FINAL: " + dateBR(dueDate), 18, true);
  add("EMISSÃO: " + dateBR(issued), 17, false, "left", 10);
  rule();
  add("PARCELAS", 18, true, "center", 7);
  installments.slice().sort((a,b) => String(a.due_date).localeCompare(String(b.due_date)))
    .forEach(item => add(
      String(item.installment_number || "—") + "/" +
      String(item.installment_count || "—") + "  " +
      dateBR(item.due_date) + "  " + brl(item.amount), 16, false, "left", 5
    ));
  rule();
  add("CREDOR: Bruno Henrique Alves da Silva Filho", 16);
  add("CNPJ: 46.983.352/0001-05", 16);
  add("LOCAL DE PAGAMENTO: Santo Antonio do Monte - MG", 16);
  add("PIX (TELEFONE): 37 99870-9378", 17, true, "left", 10);
  rule();
  add("DECLARAÇÃO DE COMPROMISSO", 16, true, "center", 6);
  add("Declaro que conferi os dados, reconheço o valor acima como compromisso financeiro referente às compras e parcelas discriminadas e me comprometo a realizar o pagamento até os vencimentos indicados. A assinatura abaixo representa minha concordância com este registro.", 15, false, "left", 10);
  add("ASSINATURA ELETRÔNICA (IMAGEM)", 15, true, "center", 6);

  let signatureImage = null;
  if (signatureData) {
    signatureImage = new Image();
    signatureImage.src = signatureData;
    await new Promise((resolve, reject) => {
      signatureImage.onload = resolve;
      signatureImage.onerror = reject;
    });
    rows.push({ signature: true, spacer: 10 });
  }
  rows.push({ value: "Assinado por: " + (customer.name || "Cliente"), size: 14, align: "left", gap: 2 });
  rows.push({ value: "Data/hora: " + signatureDateTime, size: 14, align: "left", gap: 2 });
  rows.push({ value: "ID: " + documentId, size: 14, align: "left", gap: 10 });
  add("Documento particular de compromisso.", 13, false, "center", 2);
  add("Não é cupom fiscal nem comprovante de pagamento realizado ou quitação.", 13, false, "center", 2);

  let height = 24;
  rows.forEach(row => {
    if (row.rule) height += row.spacer + 1;
    else if (row.signature) height += 112 + row.spacer;
    else if (row.spacer !== undefined && !row.value) height += row.spacer;
    else if (row.value) height += row.size * 1.35 + (row.gap || 0);
  });
  canvas.width = width;
  canvas.height = Math.ceil(height + 24);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#111";
  let y = 16;
  rows.forEach(row => {
    if (row.rule) {
      y += row.spacer;
      ctx.strokeStyle = "#111";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padding, y);
      ctx.lineTo(width - padding, y);
      ctx.stroke();
      y += 8;
    } else if (row.signature) {
      ctx.drawImage(signatureImage, padding + 24, y, contentWidth - 48, 88);
      y += 88 + row.spacer;
      ctx.beginPath();
      ctx.moveTo(padding + 24, y);
      ctx.lineTo(width - padding - 24, y);
      ctx.stroke();
      y += 8;
    } else if (row.value) {
      ctx.font = `${row.bold ? "bold " : ""}${row.size}px Arial`;
      ctx.textAlign = row.align || "left";
      const x = row.align === "center" ? width / 2 : padding;
      ctx.fillText(row.value, x, y + row.size);
      y += row.size * 1.35 + (row.gap || 0);
    } else {
      y += row.spacer || 0;
    }
  });

  const blob = await new Promise((resolve, reject) =>
    canvas.toBlob(value => value ? resolve(value) : reject(new Error("Não foi possível preparar a imagem do cupom.")), "image/png")
  );
  // A imagem fica pronta antes do segundo toque do usuário.
  // No Safari/iOS, navigator.share precisa ser chamado diretamente
  // dentro de um gesto explícito, sem awaits anteriores.
  return new File([blob], "SS-Cobrancas-recibo.png", {
    type: "image/png",
    lastModified: Date.now()
  });
}

function generateThermalReceipt(customerId) {
  const customer = records.find(item => item.id === customerId);
  if (!customer) return;
  const installments = (customer.sales || []).flatMap(sale => (sale.installments || []).map(item => ({ ...item, sale })));
  if (!installments.length) {
    alert("Este cliente ainda não possui notas cadastradas para gerar o recibo.");
    return;
  }
  const total = installments.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const dueDates = installments.map(item => item.due_date).filter(Boolean).sort();
  const dueDate = dueDates[dueDates.length - 1];
  const cnpj = "46.983.352/0001-05";
  const creditor = "Bruno Henrique Alves da Silva Filho";
  const issued = today();
  const signedAt = new Date();
  const signatureDateTime = signedAt.toLocaleString("pt-BR");
  const documentId = "SS-" + signedAt.getTime().toString(36).toUpperCase();
  const safeName = String(customer.name || "cliente").toLowerCase().normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-");
  const fileName = "recibo-assinado-58mm-" + safeName + ".pdf";
  const output = window.open("", "_blank");
  if (!output) {
    alert("O navegador bloqueou a abertura. Permita pop-ups para o SS Cobranças e tente novamente.");
    return;
  }
  output.document.open();
  output.document.write('<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Assinatura do compromisso</title><style>*{box-sizing:border-box}body{margin:0;padding:18px;background:#f2f2f2;color:#111;font-family:Arial,sans-serif}main{max-width:460px;margin:0 auto;background:#fff;padding:18px;border-radius:12px}h2{font-size:20px;margin:0 0 8px}p{font-size:14px;line-height:1.45}.summary{background:#f4f1fa;padding:12px;border-radius:9px;margin:14px 0}canvas{display:block;width:100%;height:180px;border:2px dashed #888;border-radius:8px;background:#fff;touch-action:none}label{display:flex;gap:9px;align-items:flex-start;font-size:13px;line-height:1.4;margin:14px 0}input{width:19px;height:19px;flex:0 0 auto}.actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:14px}button,a{display:block;border:0;border-radius:8px;padding:14px;text-align:center;font-size:14px;font-weight:700;text-decoration:none;background:#5423a8;color:#fff}button.secondary{background:#e8e8e8;color:#222}button:disabled{opacity:.45}small{color:#555;line-height:1.4}</style></head><body><main><h2>Assinatura do compromisso</h2><p>Peça ao cliente para conferir os dados e assinar no espaço abaixo, usando o dedo.</p><div class="summary"><strong>' + esc(customer.name || "Cliente") + '</strong><br>Valor total: <strong>' + brl(total) + '</strong><br>Vencimento final: <strong>' + dateBR(dueDate) + '</strong></div><canvas id="signature" aria-label="Campo para assinatura"></canvas><div class="actions"><button class="secondary" id="clearSignature" type="button">Limpar assinatura</button><button id="confirmSignature" type="button" disabled>Gerar recibo assinado</button></div><label><input id="consent" type="checkbox"><span>Declaro que conferi os dados acima, reconheço o compromisso financeiro descrito no documento e concordo em assiná-lo eletronicamente.</span></label><small>A assinatura será inserida como imagem no recibo, junto da data e hora. A assinatura desenhada não é, por si só, uma certificação digital nem garante automaticamente validade jurídica.</small><div id="status" role="status"></div></main><script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"><\/script></body></html>');
  output.document.close();

  const canvas = output.document.getElementById("signature");
  const ctx = canvas.getContext("2d");
  const consent = output.document.getElementById("consent");
  const confirmButton = output.document.getElementById("confirmSignature");
  const status = output.document.getElementById("status");
  let drawing = false;
  let hasSignature = false;
  const resizeCanvas = () => {
    const rect = canvas.getBoundingClientRect();
    const ratio = output.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * ratio);
    canvas.height = Math.round(rect.height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111";
  };
  resizeCanvas();
  const point = event => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  canvas.addEventListener("pointerdown", event => {
    event.preventDefault();
    drawing = true;
    canvas.setPointerCapture?.(event.pointerId);
    const p = point(event);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
  });
  canvas.addEventListener("pointermove", event => {
    if (!drawing) return;
    event.preventDefault();
    const p = point(event);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    hasSignature = true;
    confirmButton.disabled = !(hasSignature && consent.checked);
  });
  const stopDrawing = () => { drawing = false; };
  canvas.addEventListener("pointerup", stopDrawing);
  canvas.addEventListener("pointercancel", stopDrawing);
  output.document.getElementById("clearSignature").addEventListener("click", () => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    hasSignature = false;
    confirmButton.disabled = true;
  });
  consent.addEventListener("change", () => {
    confirmButton.disabled = !(hasSignature && consent.checked);
  });

  const generate = signatureData => {
    try {
      const jsPDF = output.jspdf?.jsPDF;
      if (!jsPDF) throw new Error("A biblioteca de PDF não carregou. Verifique sua conexão.");
      const height = Math.max(230, 215 + installments.length * 8);
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: [58, height] });
      const x = 5, width = 48;
      let y = 8;
      const line = () => { doc.setLineWidth(0.25); doc.setDrawColor(0); doc.line(x, y, x + width, y); y += 4; };
      const center = (value, size = 8, bold = false) => {
        doc.setFont("courier", bold ? "bold" : "normal");
        doc.setFontSize(size);
        const lines = doc.splitTextToSize(String(value), width);
        doc.text(lines, 29, y, { align: "center" });
        y += lines.length * (size * 0.42) + 1.5;
      };
      const left = (label, value, bold = false) => {
        doc.setFont("courier", bold ? "bold" : "normal");
        doc.setFontSize(7.5);
        const lines = doc.splitTextToSize(label + value, width);
        doc.text(lines, x, y);
        y += lines.length * 3.4 + 1.2;
      };
      center("SS VARIEDADES", 11, true);
      center("RECIBO DE COMPROMISSO", 8, true);
      center("DE PAGAMENTO", 8, true);
      line();
      left("CLIENTE: ", customer.name || "—", true);
      left("CPF: ", customer.cpf || "Não informado");
      left("TELEFONE: ", customer.phone || "Não informado");
      line();
      left("VALOR TOTAL: ", brl(total), true);
      left("VENCIMENTO FINAL: ", dateBR(dueDate), true);
      left("EMISSAO: ", dateBR(issued));
      y += 1;
      line();
      center("PARCELAS", 8, true);
      installments.sort((a,b) => String(a.due_date).localeCompare(String(b.due_date)));
      installments.forEach(item => left(String(item.installment_number || "—") + "/" + String(item.installment_count || "—") + "  " + dateBR(item.due_date) + "  ", brl(item.amount)));
      line();
      left("CREDOR: ", creditor);
      left("CNPJ: ", cnpj);
      left("LOCAL DE PAGAMENTO: ", "Santo Antonio do Monte - MG");
      left("PIX (TELEFONE): ", "37 99870-9378", true);
      y += 3;
      line();
      center("DECLARACAO DE COMPROMISSO", 7, true);
      doc.setFont("courier", "normal");
      doc.setFontSize(6.5);
      const commitment = "Declaro que conferi os dados, reconheco o valor acima como compromisso financeiro referente as compras e parcelas discriminadas e me comprometo a realizar o pagamento ate os vencimentos indicados. A assinatura abaixo representa minha concordancia com este registro.";
      const commitmentLines = doc.splitTextToSize(commitment, width);
      doc.text(commitmentLines, x, y);
      y += commitmentLines.length * 2.9 + 4;
      center("ASSINATURA ELETRONICA (IMAGEM)", 6.5, true);
      doc.addImage(signatureData, "PNG", 8, y, 42, 14);
      y += 17;
      doc.setLineWidth(0.2);
      doc.line(8, y, 50, y);
      y += 4;
      doc.setFont("courier", "normal");
      doc.setFontSize(6);
      doc.text("Assinado por: " + String(customer.name || "Cliente"), x, y); y += 3;
      doc.text("Data/hora: " + signatureDateTime, x, y); y += 3;
      doc.text("ID: " + documentId, x, y); y += 5;
      center("Documento particular de compromisso.", 6);
      center("Nao e cupom fiscal nem comprovante", 6);
      center("de pagamento realizado ou quitacao.", 6);
      const blob = doc.output("blob");
      const url = output.URL.createObjectURL(blob);
      const actions = output.document.createElement("div");
      actions.className = "actions";
      const openLink = output.document.createElement("a");
      openLink.href = url; openLink.target = "_blank"; openLink.download = fileName;
      openLink.textContent = "Abrir recibo PDF";
      const shareButton = output.document.createElement("button");
      shareButton.type = "button"; shareButton.textContent = "Compartilhar PDF";
      const printButton = output.document.createElement("button");
      printButton.type = "button";
      printButton.textContent = "Abrir recibo para impressão 58 mm";
      actions.append(openLink, shareButton, printButton);
      output.document.querySelector("main").appendChild(actions);

      printButton.addEventListener("click", () => {
        const sortedInstallments = installments.slice().sort((a, b) =>
          String(a.due_date).localeCompare(String(b.due_date))
        );
        const installmentRows = sortedInstallments.map(item =>
          '<tr><td>' + esc(String(item.installment_number || "—") + "/" + String(item.installment_count || "—")) +
          '</td><td>' + esc(dateBR(item.due_date)) +
          '</td><td class="money">' + esc(brl(item.amount)) + '</td></tr>'
        ).join("");
        const signatureMarkup = signatureData
          ? '<img class="signature" src="' + signatureData + '" alt="Assinatura do cliente">'
          : '<div class="signature-empty">Assinatura não disponível</div>';

        // Substitui o conteúdo da janela por uma página exclusiva do recibo.
        // Assim o botão Imprimir do navegador PractiPrint nunca captura a lista de clientes.
        output.document.open();
        output.document.write(`<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Recibo SS Variedades - 58 mm</title>
<style>
  *{box-sizing:border-box}
  @page{size:58mm auto;margin:2mm}
  html,body{margin:0;padding:0;background:#fff;color:#111}
  body{font-family:Arial,sans-serif;width:54mm;margin:0 auto;font-size:10pt;line-height:1.25}
  .receipt{width:100%;padding:2mm 0}
  h1{font-size:15pt;text-align:center;margin:0 0 2mm}
  .subtitle{text-align:center;font-weight:bold;font-size:10pt;margin-bottom:3mm}
  .rule{border-top:1px dashed #222;margin:3mm 0}
  .field{margin:1.5mm 0;overflow-wrap:anywhere}
  .strong{font-weight:bold}
  table{width:100%;border-collapse:collapse;font-size:9pt}
  th,td{text-align:left;padding:1.2mm 0;vertical-align:top}
  th{border-bottom:1px solid #222}
  .money{text-align:right;white-space:nowrap}
  .signature{display:block;width:100%;height:20mm;object-fit:contain;margin:2mm 0}
  .signature-empty{height:20mm}
  .center{text-align:center}
  .small{font-size:8pt}
  .print-hint{font:14px Arial,sans-serif;background:#eee;padding:10px;margin:8px 0;text-align:center}
  @media print{.print-hint{display:none}body{width:54mm}}
</style>
</head>
<body>
<div class="print-hint">Recibo pronto. Use o comando Imprimir do PractiPrint para imprimir somente este documento.</div>
<main class="receipt">
<h1>SS VARIEDADES</h1>
<div class="subtitle">RECIBO DE COMPROMISSO DE PAGAMENTO</div>
<div class="rule"></div>
<div class="field"><b>CLIENTE:</b> ${esc(customer.name || "—")}</div>
<div class="field"><b>CPF:</b> ${esc(customer.cpf || "Não informado")}</div>
<div class="field"><b>TELEFONE:</b> ${esc(customer.phone || "Não informado")}</div>
<div class="rule"></div>
<div class="field strong">VALOR TOTAL: ${esc(brl(total))}</div>
<div class="field strong">VENCIMENTO FINAL: ${esc(dateBR(dueDate))}</div>
<div class="field">EMISSÃO: ${esc(dateBR(issued))}</div>
<div class="rule"></div>
<div class="strong center">PARCELAS</div>
<table><thead><tr><th>Nº</th><th>Vencimento</th><th class="money">Valor</th></tr></thead><tbody>${installmentRows}</tbody></table>
<div class="rule"></div>
<div class="field"><b>CREDOR:</b> Bruno Henrique Alves da Silva Filho</div>
<div class="field"><b>CNPJ:</b> 46.983.352/0001-05</div>
<div class="field"><b>LOCAL:</b> Santo Antônio do Monte - MG</div>
<div class="field strong">PIX (TELEFONE): 37 99870-9378</div>
<div class="rule"></div>
<div class="strong center">DECLARAÇÃO DE COMPROMISSO</div>
<p>Declaro que conferi os dados, reconheço o valor acima como compromisso financeiro referente às compras e parcelas discriminadas e me comprometo a realizar o pagamento até os vencimentos indicados. A assinatura abaixo representa minha concordância com este registro.</p>
<div class="strong center">ASSINATURA ELETRÔNICA</div>
${signatureMarkup}
<div class="field">Assinado por: ${esc(customer.name || "Cliente")}</div>
<div class="field">Data/hora: ${esc(signatureDateTime)}</div>
<div class="field small">ID: ${esc(documentId)}</div>
<div class="rule"></div>
<p class="small center">Documento particular de compromisso. Não é cupom fiscal nem comprovante de pagamento realizado ou quitação.</p>
</main>
</body></html>`);
        output.document.close();
      });
      shareButton.addEventListener("click", async () => {
        try {
          const file = new File([blob], fileName, { type: "application/pdf" });
          if (output.navigator.share && (!output.navigator.canShare || output.navigator.canShare({ files: [file] }))) {
            await output.navigator.share({ files: [file], title: "Recibo SS Variedades" });
          } else output.location.href = url;
        } catch (error) {
          if (error.name !== "AbortError") status.textContent = "Não foi possível compartilhar. Use Abrir recibo PDF.";
        }
      });
      status.textContent = "Recibo assinado gerado. Abra ou compartilhe o PDF para imprimir.";
      canvas.style.display = "none";
      output.document.getElementById("clearSignature").style.display = "none";
      confirmButton.style.display = "none";
      consent.parentElement.style.display = "none";
    } catch (error) {
      console.error("Erro ao gerar recibo térmico:", error);
      status.textContent = "Não foi possível gerar o recibo: " + error.message;
    }
  };

  confirmButton.addEventListener("click", () => {
    if (!hasSignature || !consent.checked) return;
    confirmButton.disabled = true;
    status.textContent = "Gerando recibo assinado…";
    const signatureData = canvas.toDataURL("image/png");
    const started = Date.now();
    const wait = () => {
      if (output.jspdf?.jsPDF) return generate(signatureData);
      if (Date.now() - started > 12000) {
        confirmButton.disabled = false;
        status.textContent = "Falha ao carregar o gerador de PDF. Verifique a conexão.";
        return;
      }
      output.setTimeout(wait, 200);
    };
    wait();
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
   VALIDAÇÃO DE CPF — DÍGITOS VERIFICADORES
===================================================== */
function onlyCpfDigits(value) {
  return String(value || "").replace(/\\D/g, "").slice(0, 11);
}

function formatCpf(value) {
  const digits = onlyCpfDigits(value);
  return digits
    .replace(/(\\d{3})(\\d)/, "$1.$2")
    .replace(/(\\d{3})(\\d)/, "$1.$2")
    .replace(/(\\d{3})(\\d{1,2})$/, "$1-$2");
}

function validateCpf(value) {
  const cpf = onlyCpfDigits(value);
  if (cpf.length !== 11 || /^(\\d)\\1{10}$/.test(cpf)) return false;

  const calculateDigit = (base, factor) => {
    let total = 0;
    for (const digit of base) total += Number(digit) * factor--;
    const remainder = (total * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };

  const first = calculateDigit(cpf.slice(0, 9), 10);
  if (first !== Number(cpf[9])) return false;
  const second = calculateDigit(cpf.slice(0, 10), 11);
  return second === Number(cpf[10]);
}

function updateCpfValidation() {
  const input = $("clientCpf");
  const status = $("clientCpfStatus");
  if (!input || !status) return true;

  const digits = onlyCpfDigits(input.value);
  input.setCustomValidity("");

  if (!digits.length) {
    status.textContent = "CPF opcional. Se informado, os dígitos serão conferidos.";
    status.style.color = "";
    return true;
  }

  if (digits.length < 11) {
    status.textContent = `Faltam ${11 - digits.length} dígito(s) para completar o CPF.`;
    status.style.color = "#b7791f";
    return false;
  }

  if (validateCpf(digits)) {
    status.textContent = "CPF válido: os dois dígitos verificadores conferem.";
    status.style.color = "#16834a";
    return true;
  }

  status.textContent = "CPF inválido: confira os números e os dois últimos dígitos.";
  status.style.color = "#c0392b";
  input.setCustomValidity("Informe um CPF válido.");
  return false;
}

$("clientCpf")?.addEventListener("input", event => {
  const formatted = formatCpf(event.target.value);
  event.target.value = formatted;
  updateCpfValidation();
});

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

  if (!updateCpfValidation()) {
    msg("clientFormMessage", "CPF inválido. Confira os números antes de salvar.");
    $("clientCpf")?.focus();
    return;
  }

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
  const categoryByFilter = {
    rebote: "Rebote",
    received: "Recebido",
    overdue: "Vencido"
  };

  const items = allInstallments()
    .filter(item =>
      item.customer.name.toLowerCase().includes(query) &&
      installmentSituation(item) === categoryByFilter[selectedNotesFilter]
    )
    .sort((a, b) => a.due_date.localeCompare(b.due_date));

  document.querySelectorAll("[data-note-filter]").forEach(button => {
    const active = button.dataset.noteFilter === selectedNotesFilter;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });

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
  `).join("") || "<p>Nenhuma nota nesta categoria.</p>";

  container.querySelectorAll("[data-pay]").forEach(button => {
    button.addEventListener("click", () => togglePayment(button));
  });
}

document.querySelectorAll("[data-note-filter]").forEach(button => {
  button.addEventListener("click", () => {
    selectedNotesFilter = button.dataset.noteFilter;
    renderNotes();
  });
});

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

let pageTransitionToken = 0;

function openPage(page) {
  if (page === "today") {
    ensureTodayPage();
    renderToday();
  }

  const target = document.getElementById(`page-${page}`);
  if (!target) return;

  const token = ++pageTransitionToken;
  const pages = [...document.querySelectorAll(".app-page")];

  // Nunca mantém duas páginas visíveis ao mesmo tempo: isso evita o flash
  // da tela anterior durante toques rápidos ou animações interrompidas.
  pages.forEach(section => {
    section.classList.remove("is-entering", "is-leaving");
    if (section !== target) section.classList.add("hidden");
  });

  target.classList.remove("hidden");
  void target.offsetWidth;
  target.classList.add("is-entering");

  const finishTransition = () => {
    if (token !== pageTransitionToken) return;
    target.removeEventListener("animationend", onEnterAnimationEnd);
    target.classList.remove("is-entering");
  };

  const onEnterAnimationEnd = event => {
    if (event.target !== target || event.animationName !== "ssPageEnterOnly") return;
    finishTransition();
  };

  target.addEventListener("animationend", onEnterAnimationEnd);
  window.setTimeout(finishTransition, 240);

  document.querySelectorAll("[data-page]").forEach(button => {
    button.classList.toggle("active", button.dataset.page === page);
  });

  if (page === "profile") renderProfile();
  window.scrollTo(0, 0);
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

  // Mantém o resumo visível mesmo depois de sair e voltar à tela.
  const status = $("notificationmsg");
  if (status) {
    const general = notificationPreferences.general_enabled;
    const morning = general && notificationPreferences.morning_enabled;
    const evening = general && notificationPreferences.evening_enabled;

    status.textContent = general
      ? `Lembretes ativados: Bom dia às 07:00 ${morning ? "✓" : "—"} | Boa noite às 18:00 ${evening ? "✓" : "—"}.`
      : "Lembretes gerais desativados. Ative para receber os avisos programados.";
  }
}

function notificationCacheKey() {
  return currentUser ? `ss-notification-preferences:${currentUser.id}` : null;
}

function readCachedNotificationPreferences() {
  const key = notificationCacheKey();
  if (!key) return null;
  try {
    const cached = JSON.parse(localStorage.getItem(key) || "null");
    if (!cached || typeof cached !== "object") return null;
    return {
      general_enabled: cached.general_enabled !== false,
      morning_enabled: cached.morning_enabled === true,
      evening_enabled: cached.evening_enabled !== false
    };
  } catch {
    return null;
  }
}

function cacheNotificationPreferences(preferences) {
  const key = notificationCacheKey();
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(preferences));
  } catch (error) {
    console.warn("Não foi possível guardar as preferências neste aparelho:", error);
  }
}

async function loadNotificationPreferences() {
  if (!db || !currentUser) return;

  // Mostra imediatamente a última configuração deste aparelho enquanto consulta o banco.
  const cached = readCachedNotificationPreferences();
  if (cached) {
    notificationPreferences = cached;
    renderNotificationPreferences();
  }

  const { data, error } = await db
    .from("notification_preferences")
    .select("general_enabled,morning_enabled,evening_enabled")
    .eq("user_id", currentUser.id)
    .maybeSingle();

  if (error) {
    console.error("Erro ao carregar preferências:", error);
    msg("notificationmsg", "Não foi possível confirmar as preferências no servidor. Mantive a última configuração salva neste aparelho.");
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
    // Se duas inicializações ocorrerem juntas, não sobrescreve uma linha existente.
    const initialPreferences = cached || notificationPreferences;
    const { error: insertError } = await db
      .from("notification_preferences")
      .upsert({
        user_id: currentUser.id,
        ...initialPreferences
      }, {
        onConflict: "user_id",
        ignoreDuplicates: true
      });

    if (insertError) {
      console.error("Erro ao inicializar preferências:", insertError);
      msg("notificationmsg", "Não foi possível inicializar as preferências no servidor.");
    }

    // Lê novamente para obter inclusive uma linha criada por outra inicialização.
    const { data: saved, error: reloadError } = await db
      .from("notification_preferences")
      .select("general_enabled,morning_enabled,evening_enabled")
      .eq("user_id", currentUser.id)
      .maybeSingle();

    if (!reloadError && saved) {
      notificationPreferences = {
        general_enabled: saved.general_enabled ?? true,
        morning_enabled: saved.morning_enabled ?? false,
        evening_enabled: saved.evening_enabled ?? true
      };
    } else if (reloadError) {
      console.error("Erro ao confirmar preferências:", reloadError);
    }
  }

  cacheNotificationPreferences(notificationPreferences);
  renderNotificationPreferences();
}

async function saveNotificationPreference(field) {
  if (!db || !currentUser) {
    msg("notificationmsg", "Entre novamente no aplicativo para alterar as notificações.");
    return;
  }

  const buttons = [
    "notificationsMasterToggle",
    "morningToggle",
    "eveningToggle"
  ];

  buttons.forEach(id => {
    if ($(id)) $(id).disabled = true;
  });

  // Ao ativar um horário, habilita também o controle geral automaticamente.
  // Isso evita que o botão das 07:00 fique bloqueado quando o geral estiver desligado.
  const next = {
    ...notificationPreferences,
    [field]: !notificationPreferences[field]
  };

  if (field !== "general_enabled" && next[field]) {
    next.general_enabled = true;
  }

  try {
    const { error } = await db
      .from("notification_preferences")
      .upsert({
        user_id: currentUser.id,
        ...next,
        updated_at: new Date().toISOString()
      }, { onConflict: "user_id" });

    if (error) {
      console.error("Erro ao salvar preferências de notificação:", error);
      msg("notificationmsg", "Não foi possível salvar: " + error.message);
      return;
    }

    notificationPreferences = next;
    cacheNotificationPreferences(notificationPreferences);
    msg("notificationmsg", "Preferências salvas no servidor e neste iPhone.");
  } catch (error) {
    console.error("Falha inesperada ao salvar notificações:", error);
    msg("notificationmsg", "Falha de conexão ao salvar. Tente novamente.");
  } finally {
    renderNotificationPreferences();
  }
}

// Os três controles precisam de listeners explícitos para responder ao toque.
$("notificationsMasterToggle")?.addEventListener("click", () => {
  saveNotificationPreference("general_enabled");
});
$("morningToggle")?.addEventListener("click", () => {
  saveNotificationPreference("morning_enabled");
});
$("eveningToggle")?.addEventListener("click", () => {
  saveNotificationPreference("evening_enabled");
});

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

  // Sempre inicia bloqueado. A sessão do Supabase pode continuar salva,
  // mas nunca deve liberar a interface automaticamente após recarregar o app.
  showApp(false);
  currentUser = null;

  const { error } = await db.auth.getSession();

  if (error) {
    msg("authmsg", error.message);
    return;
  }

  // A sessão existente é mantida para permitir a autenticação por Passkey
  // ou senha, mas eventos de inicialização/renovação não desbloqueiam o app.
  db.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") {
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



/* =====================================================
   RELATÓRIO PDF — NOTAS
===================================================== */
function classifyReportInstallment(item) {
  if (item.status === "paid") return "received";
  if (item.due_date < today()) return "overdue";
  return "rebote";
}

function reportRows() {
  const start = $("reportStartDate")?.value || "";
  const end = $("reportEndDate")?.value || "";
  if (start && end && start > end) {
    msg("reportMessage", "A data inicial não pode ser posterior à data final.");
    return null;
  }
  return allInstallments()
    .filter(item => {
      if (start && item.due_date < start) return false;
      if (end && item.due_date > end) return false;
      return true;
    })
    .sort((a,b) => String(a.customer?.name || "").localeCompare(String(b.customer?.name || ""), "pt-BR") ||
      a.due_date.localeCompare(b.due_date));
}

function reportEscape(value) {
  return String(value ?? "").replace(/[&<>"]/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"
  }[ch]));
}

function routeNameForCustomer(customer) {
  return routes.find(route => route.id === customer?.route_id)?.name || "Sem rota";
}

function buildReportSection(title, rows, tone) {
  const body = rows.length ? rows.map(item => `
    <tr>
      <td>${reportEscape(item.customer?.name || "—")}</td>
      <td>${reportEscape(item.customer?.phone || "—")}</td>
      <td>${reportEscape(routeNameForCustomer(item.customer))}</td>
      <td>${dateBR(item.due_date)}</td>
    </tr>`).join("") : `<tr><td class="empty" colspan="4">Nenhum registro neste grupo.</td></tr>`;
  return `
    <section class="report-section ${tone}">
      <div class="section-title"><h2>${title}</h2><span>${rows.length} ${rows.length === 1 ? "registro" : "registros"}</span></div>
      <table>
        <thead><tr><th>Nome</th><th>Telefone</th><th>Rota</th><th>Data de vencimento</th></tr></thead>
        <tbody>${body}</tbody>
      </table>
    </section>`;
}

function exportNotesReportPdf() {
  const items = reportRows();
  if (!items) return;

  const filters = {
    rebote: $("reportFilterRebote")?.checked !== false,
    received: $("reportFilterReceived")?.checked !== false,
    overdue: $("reportFilterOverdue")?.checked !== false
  };
  const groups = {
    rebote: items.filter(item => classifyReportInstallment(item) === "rebote"),
    received: items.filter(item => classifyReportInstallment(item) === "received"),
    overdue: items.filter(item => classifyReportInstallment(item) === "overdue")
  };
  Object.keys(groups).forEach(key => {
    if (!filters[key]) groups[key] = [];
  });
  const visibleGroups = Object.entries(groups).filter(([, rows]) => rows.length > 0);
  const totalCount = visibleGroups.reduce((sum, [, rows]) => sum + rows.length, 0);
  if (!totalCount) {
    msg("reportMessage", "Nenhuma nota encontrada nas categorias selecionadas e no período informado.");
    return;
  }

  const sumAmount = rows => rows.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const totalAmount = visibleGroups.reduce((sum, [, rows]) => sum + sumAmount(rows), 0);
  const generatedAt = new Date().toLocaleString("pt-BR");
  const period = [
    $("reportStartDate")?.value ? dateBR($("reportStartDate").value) : null,
    $("reportEndDate")?.value ? dateBR($("reportEndDate").value) : null
  ].filter(Boolean).join(" até ") || "Todas as datas";

  const pdfWindow = window.open("", "_blank");
  if (!pdfWindow) {
    msg("reportMessage", "O navegador bloqueou a abertura do PDF. Permita pop-ups para este site e tente novamente.");
    return;
  }

  pdfWindow.document.open();
  pdfWindow.document.write(`<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Relatório de cobranças</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#fff;color:#111;font-family:Arial,sans-serif;padding:24px}
main{max-width:520px;margin:10vh auto;text-align:center;border:1px solid #bbb;padding:28px 20px}
h2{margin:0 0 12px;font-size:21px}p{color:#444;line-height:1.5}
a{display:flex;align-items:center;justify-content:center;min-height:48px;margin-top:18px;background:#111;color:#fff;text-decoration:none;font-weight:700}
button{width:100%;min-height:48px;margin-top:12px;border:1px solid #111;background:#fff;color:#111;font-size:16px;font-weight:700}
</style></head><body><main>
<h2>Gerando relatório</h2><p id="pdfStatus">Preparando o documento…</p>
<button id="pdfRetry" type="button" hidden>Tentar novamente</button>
</main>
<script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js"></script>
<script src="https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.4/jspdf.plugin.autotable.min.js"></script>
</body></html>`);
  pdfWindow.document.close();

  const reportData = {
    generatedAt,
    period,
    totalCount,
    totalAmount,
    groups: Object.fromEntries(Object.entries(groups).map(([key, rows]) => [
      key,
      rows.map(item => [
        item.customer?.name || "—",
        item.customer?.phone || "—",
        routeNameForCustomer(item.customer),
        dateBR(item.due_date)
      ])
    ])),
    totals: Object.fromEntries(Object.entries(groups).map(([key, rows]) => [
      key,
      { count: rows.length, amount: sumAmount(rows) }
    ]))
  };

  const generatePdf = () => {
    try {
      const jsPDF = pdfWindow.jspdf?.jsPDF;
      if (!jsPDF) throw new Error("A biblioteca de PDF não carregou. Verifique sua conexão e tente novamente.");
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 14;
      const usableWidth = pageWidth - margin * 2;

      doc.setTextColor(15, 15, 15);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(17);
      doc.text("RELATÓRIO DE COBRANÇAS", margin, 19);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text("SS VARIEDADES", margin, 25);
      doc.text("Período: " + reportData.period, margin, 32);
      doc.text("Emitido em: " + reportData.generatedAt, pageWidth - margin, 32, { align: "right" });
      doc.setDrawColor(40, 40, 40);
      doc.setLineWidth(0.35);
      doc.line(margin, 37, pageWidth - margin, 37);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(10);
      doc.text("RESUMO GERAL", margin, 45);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(9);
      doc.text("Quantidade de parcelas: " + reportData.totalCount, margin, 52);
      doc.text("Valor total: " + brl(reportData.totalAmount), margin + 75, 52);
      let summaryY = 60;
      const labels = { rebote: "REBOTES", received: "RECEBIDOS", overdue: "VENCIDOS" };
      Object.entries(reportData.totals).forEach(([key, data]) => {
        if (!data.count) return;
        doc.text(labels[key] + ": " + data.count + " registro(s) — " + brl(data.amount), margin, summaryY);
        summaryY += 5;
      });
      doc.line(margin, summaryY + 1, pageWidth - margin, summaryY + 1);

      const sections = [
        ["REBOTES", "rebote"],
        ["RECEBIDOS", "received"],
        ["VENCIDOS", "overdue"]
      ];
      let y = summaryY + 9;
      sections.forEach(([title, key]) => {
        const rows = reportData.groups[key];
        if (!rows.length) return;
        if (y > pageHeight - 35) { doc.addPage(); y = 18; }
        doc.setTextColor(15, 15, 15);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(10);
        doc.text(title + " (" + rows.length + ") — " + brl(reportData.totals[key].amount), margin, y);
        y += 3;
        if (typeof doc.autoTable !== "function") throw new Error("O módulo de tabelas não carregou. Verifique sua conexão e tente novamente.");
        doc.autoTable({
          startY: y,
          head: [["Nome", "Telefone", "Rota", "Vencimento"]],
          body: rows,
          theme: "plain",
          margin: { left: margin, right: margin },
          styles: { font: "helvetica", fontSize: 8, cellPadding: 2.1, textColor: [20, 20, 20], lineColor: [170, 170, 170], lineWidth: 0.15 },
          headStyles: { fillColor: [235, 235, 235], textColor: [15, 15, 15], fontStyle: "bold" },
          alternateRowStyles: { fillColor: [248, 248, 248] },
          columnStyles: { 0: { cellWidth: 55 }, 1: { cellWidth: 34 }, 2: { cellWidth: 42 }, 3: { cellWidth: "auto" } },
          didDrawPage: () => {
            doc.setFont("helvetica", "normal");
            doc.setFontSize(7);
            doc.setTextColor(90, 90, 90);
            doc.text("SS VARIEDADES · RELATÓRIO DE COBRANÇAS", margin, pageHeight - 8);
            doc.text("Página " + doc.internal.getNumberOfPages(), pageWidth - margin, pageHeight - 8, { align: "right" });
          }
        });
        y = doc.lastAutoTable.finalY + 9;
      });

      const blobUrl = pdfWindow.URL.createObjectURL(doc.output("blob"));
      pdfWindow.document.body.innerHTML = `<main><h2>Relatório pronto</h2><p>O PDF foi gerado. Toque abaixo para abrir e use Compartilhar no iPhone para salvar em Arquivos.</p><a id="openGeneratedPdf" href="${blobUrl}">ABRIR PDF</a></main>`;
      pdfWindow.document.getElementById("openGeneratedPdf").click();
      msg("reportMessage", "Relatório gerado.");
    } catch (error) {
      console.error("Falha ao gerar PDF:", error);
      const status = pdfWindow.document.getElementById("pdfStatus");
      if (status) status.textContent = error.message || "Não foi possível gerar o PDF.";
      const retry = pdfWindow.document.getElementById("pdfRetry");
      if (retry) { retry.hidden = false; retry.onclick = generatePdf; }
      msg("reportMessage", error.message || "Não foi possível gerar o PDF.");
    }
  };

  const waitForLibraries = () => {
    if (pdfWindow.jspdf?.jsPDF) { generatePdf(); return; }
    let attempts = 0;
    const check = () => {
      attempts += 1;
      if (pdfWindow.jspdf?.jsPDF) generatePdf();
      else if (attempts < 40) pdfWindow.setTimeout(check, 250);
      else {
        const status = pdfWindow.document.getElementById("pdfStatus");
        if (status) status.textContent = "Não foi possível carregar o gerador de PDF. Verifique a internet e tente novamente.";
        const retry = pdfWindow.document.getElementById("pdfRetry");
        if (retry) { retry.hidden = false; retry.onclick = waitForLibraries; }
      }
    };
    check();
  };
  waitForLibraries();
}

$("exportNotesPdf")?.addEventListener("click", () => openPage("report"));
$("backFromReport")?.addEventListener("click", () => openPage("notes"));
$("generateReportPdf")?.addEventListener("click", exportNotesReportPdf);
$("reportStartDate")?.addEventListener("change", () => msg("reportMessage",""));
$("reportEndDate")?.addEventListener("change", () => msg("reportMessage",""));

