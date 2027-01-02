const chaosPage = document.querySelector(".chaos");

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;


const SHARED_PACK_REDIRECT_KEY = "sonaraRedirectAfterAuth";

const SEO_RETURN_REDIRECT_KEY = "sonaraSeoReturnAfterAuth";
const SEO_RETURN_MAX_AGE = 30 * 60 * 1000;

function normalizeSeoReturnRedirect(value) {
  if (!value) return null;

  try {
    const target = new URL(value, window.location.origin);
    const packId = String(target.searchParams.get("id") || "").trim();
    if (target.origin !== window.location.origin) return null;
    if (target.pathname !== "/app/pages/catalog/pack.html") return null;
    if (!packId) return null;
    return `${target.pathname}${target.search}`;
  } catch {
    return null;
  }
}

function rememberSeoReturnRedirectFromUrl() {
  const redirect = normalizeSeoReturnRedirect(
    new URLSearchParams(window.location.search).get("returnTo")
  );

  if (!redirect) return;

  try {
    sessionStorage.setItem(
      SEO_RETURN_REDIRECT_KEY,
      JSON.stringify({ target: redirect, requestedAt: Date.now() })
    );
  } catch {
    // La query-string a déjà transmis la destination à cette page.
  }
}

function getRememberedSeoReturnRedirect() {
  try {
    const stored = JSON.parse(sessionStorage.getItem(SEO_RETURN_REDIRECT_KEY) || "null");
    const age = Date.now() - Number(stored?.requestedAt || 0);
    const target = normalizeSeoReturnRedirect(stored?.target);
    if (target && age >= 0 && age <= SEO_RETURN_MAX_AGE) return target;
    sessionStorage.removeItem(SEO_RETURN_REDIRECT_KEY);
  } catch {
    try { sessionStorage.removeItem(SEO_RETURN_REDIRECT_KEY); } catch { /* aucun stockage */ }
  }
  return null;
}

function consumeSeoReturnRedirect() {
  const redirect = getRememberedSeoReturnRedirect();
  if (redirect) {
    try { sessionStorage.removeItem(SEO_RETURN_REDIRECT_KEY); } catch { /* aucun stockage */ }
  }
  return redirect;
}

rememberSeoReturnRedirectFromUrl();

function normalizeSharedPackRedirect(value) {
  if (!value) return null;

  try {
    const target = new URL(value, window.location.origin);
    const packId = target.searchParams.get("id");

    if (
      target.origin !== window.location.origin ||
      target.pathname !== "/app/pages/catalog/pack.html" ||
      !packId
    ) {
      return null;
    }

    return `${target.pathname}${target.search}`;
  } catch (error) {
    return null;
  }
}

function rememberSharedPackRedirectFromUrl() {
  const redirect = normalizeSharedPackRedirect(
    new URLSearchParams(window.location.search).get("redirect")
  );

  if (redirect) {
    sessionStorage.setItem(SHARED_PACK_REDIRECT_KEY, redirect);
  }
}

function getRememberedSharedPackRedirect() {
  return normalizeSharedPackRedirect(
    sessionStorage.getItem(
      SHARED_PACK_REDIRECT_KEY
    )
  );
}

function consumeSharedPackRedirect() {
  const redirect =
    getRememberedSharedPackRedirect();

  if (redirect) {
    sessionStorage.removeItem(
      SHARED_PACK_REDIRECT_KEY
    );
  }

  return redirect;
}

rememberSharedPackRedirectFromUrl();

function normalizeLoginPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("0033") && digits.length === 13) return `0${digits.slice(4)}`;
  if (digits.startsWith("33") && digits.length === 11) return `0${digits.slice(2)}`;
  return digits;
}

function navigateAfterSuccessfulAuth(profile) {
  // Called only after the backend has accepted the account and session storage.
  const target = getAccountRedirect(profile);
  if (window.SonaraPortal) window.SonaraPortal.navigate(target, "auth");
  else window.location.href = target;
}

function getAccountRedirect(profile = {}) {
  const status = String(profile.status || "").toLowerCase();
  const role = String(profile.role || "").toLowerCase();

  if ((status === "rejected" || status === "banned") && role === "both") {
    return "/home.html";
  }

  if (status === "pending") {
    return "/app/pages/auth/pending.html";
  }

  const seoReturnRedirect = consumeSeoReturnRedirect();

  if (seoReturnRedirect) {
    return seoReturnRedirect;
  }

  const sharedPackRedirect = consumeSharedPackRedirect();

  if (sharedPackRedirect) {
    return sharedPackRedirect;
  }

  if (role === "artist" || role === "both") {
    return "/app/pages/creator/dashboard.html";
  }

  return "/home.html";
}


function showInscriptionPopup({
  title = "Information",
  message = "",
  type = "info",
  buttonText = "Fermer"
}) {
  document.querySelector(".inscription-popup")?.remove();

  const popup = document.createElement("div");
  popup.className = `inscription-popup inscription-popup-${type}`;

  popup.innerHTML = `
    <div class="inscription-popup-content">
      <div class="inscription-popup-icon">
        <i data-lucide="${
          type === "success"
            ? "circle-check"
            : type === "error"
              ? "circle-x"
              : type === "warning"
                ? "triangle-alert"
                : "info"
        }"></i>
      </div>

      <h2>${title}</h2>
      <p>${message}</p>

      <button type="button" class="inscription-popup-button">
        ${buttonText}
      </button>
    </div>
  `;

  document.body.appendChild(popup);

  if (window.lucide) {
    lucide.createIcons();
  }

  const close = () => popup.remove();

  popup
    .querySelector(".inscription-popup-button")
    .addEventListener("click", close);

  popup.addEventListener("click", (event) => {
    if (event.target === popup) {
      close();
    }
  });
}

function getRegistrationFieldKey(input) {
  if (input.classList.contains("mail-input")) return "mail";
  if (input.classList.contains("password-input")) return "password";
  if (input.classList.contains("phone-input")) return "phone";
  if (input.classList.contains("pseudo-input")) return "pseudo";
  if (input.classList.contains("login-code-input")) return "login-verification-code";
  if (input.classList.contains("registration-code-input")) return "verification-code";
  return input.name || "field";
}

function ensureFieldMessage(input) {
  const fieldKey = getRegistrationFieldKey(input);
  const form = input.closest("form");
  let container = input.closest(".password-field, .registration-validation-field");

  if (!container) {
    container = document.createElement("div");
    container.className = "registration-validation-field";
    input.parentNode.insertBefore(container, input);
    container.appendChild(input);
  }

  const selector = `.field-message[data-for="${fieldKey}"]`;
  const existingMessages = form
    ? [...form.querySelectorAll(selector)]
    : [...container.querySelectorAll(selector)];

  let message = existingMessages.find(
    (element) => element.parentElement === container
  ) || existingMessages[0];

  if (!message) {
    message = document.createElement("p");
  }

  existingMessages.forEach((element) => {
    if (element !== message) element.remove();
  });

  if (message.parentElement !== container) {
    container.appendChild(message);
  }

  message.className = "field-message";
  message.dataset.for = fieldKey;
  return message;
}

function setFieldMessage(input, message = "", type = "") {
  if (!input) return;

  const fieldMessage = ensureFieldMessage(input);
  fieldMessage.textContent = message;
  fieldMessage.className = `field-message${type ? ` field-message-${type}` : ""}`;
  input.classList.toggle("input-error", type === "error");
  input.classList.toggle("input-success", type === "success");
}

function clearFormFieldErrors(form) {
  form.querySelectorAll(".formulaire").forEach((input) => {
    input.classList.remove("input-error", "input-success");
  });

  form.querySelectorAll(".field-message").forEach((message) => {
    if (!message.classList.contains("password-hint")) {
      message.textContent = "";
      message.className = "field-message";
    }
  });
}

function applyRegistrationFieldErrors(form, fieldErrors = {}) {
  const selectors = {
    mail: ".mail-input",
    pseudo: ".pseudo-input",
    password: ".password-input",
    phone: ".phone-input"
  };

  Object.entries(fieldErrors).forEach(([field, message]) => {
    const input = form.querySelector(selectors[field]);
    setFieldMessage(input, message, "error");
    form._blockedRegistrationFields?.add(field);
  });

  form._updateRegistrationSubmitState?.();
}


async function checkRegistrationFieldAvailability(form, field) {
  const inputs = {
    mail: form.querySelector(".mail-input"),
    pseudo: form.querySelector(".pseudo-input"),
    password: form.querySelector(".password-input"),
    phone: form.querySelector(".phone-input")
  };

  const input = inputs[field];
  if (!input) return;

  const rawValue = field === "password" ? input.value : input.value.trim();

  const canCheck =
    field === "mail"
      ? rawValue !== "" && input.checkValidity()
      : field === "pseudo"
        ? rawValue !== ""
        : field === "phone"
          ? /^[0-9]+$/.test(rawValue)
          : rawValue.length >= PASSWORD_MIN_LENGTH && rawValue.length <= PASSWORD_MAX_LENGTH && /[0-9]/.test(rawValue);

  if (!canCheck) {
    if (field === "phone" && rawValue) {
      setFieldMessage(input, "Saisis uniquement des chiffres, sans espaces.", "error");
    } else if (field === "mail" && rawValue) {
      setFieldMessage(input, "Saisis une adresse e-mail valide, avec un @.", "error");
    } else if (field === "password" && rawValue.length >= PASSWORD_MIN_LENGTH && !/[0-9]/.test(rawValue)) {
      setFieldMessage(input, "Ajoute au moins un chiffre au mot de passe.", "error");
    }
    form._registrationAvailability[field] =
      field === "phone" && !input.required && !rawValue
        ? "valid"
        : "unknown";
    form._updateRegistrationSubmitState?.();
    return;
  }

  const requestId = (form._registrationRequestIds[field] || 0) + 1;
  form._registrationRequestIds[field] = requestId;
  form._registrationAvailability[field] = "pending";
  form._updateRegistrationSubmitState?.();

  const payload = { [field]: rawValue };

  try {
    const response = await fetch(`${API_URL}/api/account-security/check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await response.json();

    if (form._registrationRequestIds[field] !== requestId) return;
    if (!response.ok || !data.success) {
      form._registrationAvailability[field] = "unknown";
      form._updateRegistrationSubmitState?.();
      return;
    }

    const errorMessage = data.fieldErrors?.[field];

    if (errorMessage) {
      setFieldMessage(input, errorMessage, "error");
      form._blockedRegistrationFields.add(field);
      form._registrationAvailability[field] = "error";
    } else {
      const successMessages = {
        mail: "Adresse e-mail disponible.",
        pseudo: "Pseudo disponible.",
        password: "Mot de passe disponible.",
        phone: "Numéro de téléphone disponible."
      };
      setFieldMessage(input, successMessages[field], "success");
      form._blockedRegistrationFields.delete(field);
      form._registrationAvailability[field] = "valid";
    }

    form._updateRegistrationSubmitState?.();
  } catch (error) {
    if (form._registrationRequestIds[field] !== requestId) return;
    form._registrationAvailability[field] = "unknown";
    form._updateRegistrationSubmitState?.();
    console.error(`Erreur vérification ${field} :`, error);
  }
}


function createLoginLiveVerifier({
  loginRole,
  mailInput,
  passwordInput,
  phoneInput,
  setMessage,
  onStateChange
}) {
  let timer = null;
  let requestId = 0;
  const state = { mail: false, password: false, phone: false, role: false, pending: false };

  const publish = () => onStateChange?.({ ...state });

  const schedule = () => {
    clearTimeout(timer);
    const currentRequest = ++requestId;
    const mail = mailInput.value.trim();
    const password = passwordInput.value;
    const phone = phoneInput.value.trim();

    state.mail = false;
    state.password = false;
    state.phone = false;
    state.role = false;

    if (!mail) setMessage(mailInput);
    else if (!mailInput.checkValidity()) setMessage(mailInput, "Adresse e-mail invalide.", "error");
    else setMessage(mailInput, "Vérification de l’adresse e-mail…");

    if (!phone) setMessage(phoneInput);
    else setMessage(phoneInput, "Vérification du numéro…");

    if (password.length >= PASSWORD_MIN_LENGTH) {
      setMessage(passwordInput, "Vérification du mot de passe…");
    }

    if (!mail || !mailInput.checkValidity()) {
      state.pending = false;
      publish();
      return;
    }

    state.pending = true;
    publish();

    timer = setTimeout(async () => {
      try {
        const response = await fetch(`${API_URL}/api/login/live-check`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mail, password, phone, loginRole })
        });
        const data = await response.json();
        if (currentRequest !== requestId) return;

        if (data.code === "ACCOUNT_BANNED") {
          state.pending = false;
          setMessage(mailInput, "Ce compte a été banni définitivement.", "error");
          setMessage(passwordInput);
          setMessage(phoneInput);
          publish();
          showPermanentBanDialog({ mail, password, appealUntil: data.appealUntil, banReason: data.banReason });
          return;
        }
        const checks = data.checks || {};
        state.mail = checks.mail === true;
        state.phone = checks.phone === true;
        state.password = checks.password === true;
        state.role = state.password && checks.role !== false;
        state.pending = false;

        setMessage(
          mailInput,
          state.mail ? "Adresse e-mail reconnue." : "Adresse e-mail incorrecte.",
          state.mail ? "success" : "error"
        );

        if (state.password && !state.role) {
          setMessage(mailInput, "Ce compte ne correspond pas au profil choisi.", "error");
        }

        if (phone) {
          setMessage(
            phoneInput,
            state.phone ? "Numéro de téléphone correct." : "Numéro de téléphone incorrect.",
            state.phone ? "success" : "error"
          );
        } else if (state.password && !state.phone) {
          setMessage(phoneInput, "Le téléphone est requis pour ce compte.", "error");
        }

        if (password.length >= PASSWORD_MIN_LENGTH) {
          setMessage(
            passwordInput,
            state.password ? "Mot de passe correct." : "Mot de passe incorrect.",
            state.password ? "success" : "error"
          );
        }

        publish();
      } catch (error) {
        if (currentRequest !== requestId) return;
        state.pending = false;
        publish();
        console.error("Erreur vérification connexion en direct :", error);
      }
    }, 450);
  };

  return { state, schedule };
}

async function sendRegistrationVerificationCode({ form, mail, pseudo, password, phone }) {
  const sendResponse = await fetch(`${API_URL}/api/account-security/send-code`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mail, pseudo, password, phone, purpose: "register" })
  });
  const sendData = await sendResponse.json();

  if (!sendResponse.ok || !sendData.success) {
    applyRegistrationFieldErrors(form, sendData.fieldErrors || {});
    throw new Error(sendData.message || "Impossible d'envoyer le code.");
  }

  return sendData;
}

async function verifyRegistrationCode({ mail, code }) {
  const verifyResponse = await fetch(`${API_URL}/api/account-security/verify-code`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mail, code, purpose: "register" })
  });
  const verifyData = await verifyResponse.json();

  if (!verifyResponse.ok || !verifyData.success || !verifyData.verificationToken) {
    throw new Error(verifyData.message || "Code incorrect ou expiré.");
  }

  return verifyData.verificationToken;
}

function showPermanentBanDialog({ mail, password, appealUntil, banReason, locked = false }) {
  if (document.getElementById("sonara-permanent-ban")) return;
  const dialog = document.createElement("dialog");
  dialog.id = "sonara-permanent-ban";
  dialog.setAttribute("aria-labelledby", "sonara-permanent-ban-title");
  dialog.innerHTML = `
    <div class="ban-identity">
      <svg class="ban-mark" viewBox="0 0 48 48" fill="none" aria-hidden="true" focusable="false">
        <rect x="1" y="1" width="46" height="46" rx="12" stroke="currentColor" stroke-opacity=".6"/>
        <path d="M16 16l16 16m0-16L16 32" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
      </svg>
      <span class="ban-brand">Sonara Sanction</span>
    </div>
    <h2 id="sonara-permanent-ban-title">Vous êtes banni définitivement</h2>
    <p>Vous ne pouvez plus vous connecter à ce compte. Vous pouvez contester la décision auprès de Sonara Pack.</p>
    <section class="ban-reason" aria-labelledby="sonara-ban-reason-title" hidden>
      <h3 id="sonara-ban-reason-title">Motif du bannissement</h3>
      <p data-ban-reason></p>
    </section>
    ${locked ? `<div data-appeal-identity hidden>
      <label>Adresse e-mail <input type="email" name="appealEmail" autocomplete="username"></label>
      <label>Mot de passe <input type="password" name="appealPassword" autocomplete="current-password"></label>
    </div>` : ""}
    <button type="button" data-appeal-start>Contester la décision</button>
    <form data-appeal-code hidden>
      <label>Code reçu par e-mail <input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
      <button type="submit">Valider le code</button>
    </form>
    <form data-appeal-message hidden>
      <label>Justification de votre contestation <textarea name="message" minlength="10" maxlength="2000" placeholder="Expliquez pourquoi vous demandez un réexamen." required></textarea></label>
      <button type="submit">Envoyer la contestation</button>
    </form>
    <p role="status" aria-live="polite"></p>
    ${locked ? "" : '<button type="button" data-close>Fermer</button>'}`;
  const reason = dialog.querySelector("[data-ban-reason]");
  reason.textContent = typeof banReason === "string" ? banReason.trim() : "";
  reason.parentElement.hidden = !reason.textContent;
  const start = dialog.querySelector("[data-appeal-start]");
  const close = dialog.querySelector("[data-close]");
  const identity = dialog.querySelector("[data-appeal-identity]");
  if (locked) dialog.addEventListener("cancel", event => event.preventDefault());
  const deadline = Date.parse(appealUntil);
  if (Number.isFinite(deadline)) {
    const notice = document.createElement("p");
    const expired = Date.now() >= deadline;
    start.hidden = expired;
    notice.textContent = expired ? "Le délai de 30 jours pour contester est expiré." : "Vous pouvez contester jusqu’au " + new Intl.DateTimeFormat("fr-FR", { dateStyle: "long", timeStyle: "short" }).format(deadline) + ". Sans contestation, le bannissement ne pourra plus être levé.";
    start.before(notice);
  }
  const status = dialog.querySelector("[role=status]");
  const codeForm = dialog.querySelector("[data-appeal-code]");
  const messageForm = dialog.querySelector("[data-appeal-message]");
  const verify = codeForm.querySelector('button[type="submit"]');
  const submit = messageForm.querySelector('button[type="submit"]');
  let verificationToken;
  let identityOpened = false;
  async function post(path, body) {
    const res = await fetch(API_URL + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.message || data.error || "Action impossible.");
    return data;
  }
  start.addEventListener("click", async () => {
    if (identity && !identityOpened) {
      identityOpened = true;
      identity.hidden = false;
      start.textContent = "Envoyer un code par e-mail";
      identity.querySelector("input").focus();
      return;
    }
    if (identity) {
      mail = identity.querySelector('[name="appealEmail"]').value.trim();
      password = identity.querySelector('[name="appealPassword"]').value;
    }
    start.disabled = true;
    try {
      await post("/api/login/ban-appeal", { mail, password });
      verificationToken = undefined;
      messageForm.hidden = true;
      if (identity) identity.hidden = true;
      codeForm.elements.code.value = "";
      codeForm.hidden = false;
      start.textContent = "Renvoyer le code";
      status.textContent = "Un code a été envoyé à votre adresse e-mail.";
      codeForm.elements.code.focus();
    } catch (error) {
      status.textContent = error.message;
    } finally { start.disabled = false; }
  });
  codeForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (start.disabled || verify.disabled) return;
    verify.disabled = true;
    start.disabled = true;
    try {
      const result = await post("/api/account-security/verify-code", {
        mail, code: codeForm.elements.code.value.trim(), purpose: "ban-appeal"
      });
      if (!result.verificationToken) throw new Error("Impossible de valider le code.");
      verificationToken = result.verificationToken;
      codeForm.hidden = true;
      start.hidden = true;
      messageForm.hidden = false;
      status.textContent = "Code validé. Vous pouvez maintenant expliquer votre contestation.";
      messageForm.elements.message.focus();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      verify.disabled = false;
      start.disabled = false;
    }
  });
  messageForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!verificationToken || submit.disabled) return;
    submit.disabled = true;
    try {
      await post("/api/login/ban-appeal", {
        mail, password, verificationToken, message: messageForm.elements.message.value.trim()
      });
      verificationToken = undefined;
      messageForm.hidden = true;
      start.hidden = true;
      status.textContent = "Votre contestation a été transmise à l’équipe Sonara Pack.";
      (close || status).focus();
    } catch (error) {
      status.textContent = error.message;
      start.textContent = "Demander un nouveau code";
      start.hidden = false;
    } finally { submit.disabled = false; }
  });
  close?.addEventListener("click", () => dialog.close());
  const previousTitle = document.title;
  const titleData = document.documentElement.dataset;
  const previousOriginalTitle = titleData.sonaraOriginalTitle;
  const tabIcons = Array.from(document.head.querySelectorAll('link[rel~="icon"]'), link => ({
    link, href: link.getAttribute("href"), type: link.getAttribute("type")
  }));
  dialog.addEventListener("close", () => {
    document.title = previousTitle;
    if (previousOriginalTitle === undefined) delete titleData.sonaraOriginalTitle;
    else titleData.sonaraOriginalTitle = previousOriginalTitle;
    for (const { link, href, type } of tabIcons) {
      if (href === null) link.removeAttribute("href"); else link.setAttribute("href", href);
      if (type === null) link.removeAttribute("type"); else link.setAttribute("type", type);
    }
    dialog.remove();
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
  document.title = "Sonara Sanction";
  titleData.sonaraOriginalTitle = "Sonara Sanction";
  for (const { link } of tabIcons) {
    link.setAttribute("type", "image/svg+xml");
    link.setAttribute("href", "/assets/image/sonara-sanction.svg");
  }
}

async function sendLoginVerificationCode({ mail, password, phone, loginRole }) {
  const response = await fetch(`${API_URL}/api/login/send-code`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mail, password, phone, loginRole })
  });
  const data = await response.json();

  if (!response.ok || !data.success) {
    throw Object.assign(new Error(data.error || data.message || "Impossible d'envoyer le code."), { code: data.code, appealUntil: data.appealUntil, banReason: data.banReason });
  }

  return data;
}

async function verifyLoginCode({ mail, code }) {
  const response = await fetch(`${API_URL}/api/account-security/verify-code`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mail, code, purpose: "login" })
  });
  const data = await response.json();

  if (!response.ok || !data.success || !data.verificationToken) {
    throw new Error(data.message || "Code incorrect ou expiré.");
  }

  return data.verificationToken;
}

function setupRegistrationSubmitProtection(form, submitSelector) {
  if (form.dataset.registrationProtectionBound === "true") return;
  form.dataset.registrationProtectionBound = "true";

  const submitButton = form.querySelector(submitSelector);

  let codeField = form.querySelector(".registration-code-field");
  if (!codeField) {
    codeField = document.createElement("div");
    codeField.className = "registration-validation-field registration-code-field";
    codeField.hidden = true;
    codeField.innerHTML = `
      <input type="text" class="formulaire registration-code-input" placeholder="Code à 6 chiffres" inputmode="numeric" maxlength="6" autocomplete="one-time-code">
      <p class="field-message" data-for="verification-code"></p>
    `;
    submitButton.parentNode.insertBefore(codeField, submitButton);
  }
  const codeInput = codeField.querySelector(".registration-code-input");

  const watchedFields = {
    mail: form.querySelector(".mail-input"),
    pseudo: form.querySelector(".pseudo-input"),
    password: form.querySelector(".password-input"),
    phone: form.querySelector(".phone-input")
  };

  form._blockedRegistrationFields = new Set();
  form._registrationSubmitting = false;
  form._registrationAvailability = {
    mail: "unknown",
    pseudo: "unknown",
    password: "unknown",
    phone: watchedFields.phone?.required ? "unknown" : "valid"
  };
  form._registrationRequestIds = { mail: 0, pseudo: 0, password: 0, phone: 0 };
  form._registrationWaitingForCode = false;
  form._registrationOriginalButtonText = "Envoyer le code";
  submitButton.textContent = form._registrationOriginalButtonText;

  const availabilityTimers = {};

  const scheduleAvailabilityCheck = (field) => {
    clearTimeout(availabilityTimers[field]);
    availabilityTimers[field] = setTimeout(() => {
      checkRegistrationFieldAvailability(form, field);
    }, 450);
  };

  const updateSubmitState = () => {
    const password = watchedFields.password?.value || "";
    const passwordValid =
      password.length >= PASSWORD_MIN_LENGTH &&
      password.length <= PASSWORD_MAX_LENGTH && /[0-9]/.test(password);

    const allCheckedAndAvailable = Object.values(
      form._registrationAvailability
    ).every((status) => status === "valid");

    if (form._registrationWaitingForCode) {
      submitButton.disabled =
        form._registrationSubmitting ||
        !/^\d{6}$/.test(codeInput.value.trim());
      return;
    }

    submitButton.disabled =
      form._registrationSubmitting ||
      !form.checkValidity() ||
      !passwordValid ||
      form._blockedRegistrationFields.size > 0 ||
      !allCheckedAndAvailable;
  };

  form._updateRegistrationSubmitState = updateSubmitState;

  const observedValues = new Map();
  const syncRegistrationFields = () => {
    for (const [field, input] of Object.entries(watchedFields)) {
      if (!input || observedValues.get(field) === input.value) continue;
      observedValues.set(field, input.value);
      // Invalidate any result still in flight for the previous value.
      form._registrationRequestIds[field] += 1;
      if (form._registrationWaitingForCode) {
        form._registrationWaitingForCode = false;
        codeField.hidden = true;
        codeInput.value = "";
        setFieldMessage(codeInput);
        submitButton.textContent = form._registrationOriginalButtonText;
      }
      form._blockedRegistrationFields.delete(field);
      form._registrationAvailability[field] =
        field === "phone" && !input.required && !input.value.trim()
          ? "valid"
          : "unknown";

      if (field !== "password") {
        setFieldMessage(input);
      }

      updateSubmitState();
      scheduleAvailabilityCheck(field);
    }
  };

  form._syncRegistrationFields = syncRegistrationFields;
  form.addEventListener("input", syncRegistrationFields);
  form.addEventListener("change", syncRegistrationFields);
  form.addEventListener("focusin", syncRegistrationFields);
  // Autofill and password managers can set values without firing input/change.
  const autofillCheck = setInterval(() => {
    if (!form.isConnected) {
      clearInterval(autofillCheck);
      Object.values(availabilityTimers).forEach(clearTimeout);
      return;
    }
    if (!document.hidden) syncRegistrationFields();
  }, 400);
  syncRegistrationFields();

  codeInput.addEventListener("input", () => {
    codeInput.value = codeInput.value.replace(/\D/g, "").slice(0, 6);
    setFieldMessage(codeInput);
    updateSubmitState();
  });

  form.querySelectorAll("input").forEach((input) => {
    input.addEventListener("input", updateSubmitState);
    input.addEventListener("change", updateSubmitState);
  });

  updateSubmitState();
}

function setupPasswordExperience(form) {
  const input = form.querySelector(".password-input");

  if (!input || input.dataset.passwordExperienceBound === "true") {
    return;
  }
  input.dataset.passwordExperienceBound = "true";

  input.minLength = PASSWORD_MIN_LENGTH;
  input.maxLength = PASSWORD_MAX_LENGTH;
  input.autocomplete = form.classList.contains("form-login")
    ? "current-password"
    : "new-password";

  const wrapper = document.createElement("div");
  wrapper.className = "password-field registration-validation-field";
  input.parentNode.insertBefore(wrapper, input);

  const inputRow = document.createElement("div");
  inputRow.className = "password-input-row";
  wrapper.appendChild(inputRow);
  inputRow.appendChild(input);

  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.className = "password-toggle";
  toggle.setAttribute("aria-label", "Afficher le mot de passe");
  toggle.innerHTML = '<i data-lucide="eye"></i>';
  inputRow.appendChild(toggle);

  const hint = ensureFieldMessage(input);
  hint.className = "field-message password-hint";
  hint.textContent = `${PASSWORD_MIN_LENGTH} caractères minimum`;

  const refreshHint = () => {
    const length = input.value.length;

    const remaining = Math.max(PASSWORD_MIN_LENGTH - length, 0);

    if (length === 0) {
      setFieldMessage(input, `${PASSWORD_MIN_LENGTH} caractères minimum`);
      return;
    }

    if (remaining > 0) {
      setFieldMessage(
        input,
        `${remaining} caractère${remaining > 1 ? "s" : ""} restant${remaining > 1 ? "s" : ""}`,
        "error"
      );
      return;
    }

    setFieldMessage(input, "Vérification du mot de passe…");
  };

  input.addEventListener("input", refreshHint);

  toggle.addEventListener("click", () => {
    const visible = input.type === "text";
    input.type = visible ? "password" : "text";
    toggle.setAttribute(
      "aria-label",
      visible ? "Afficher le mot de passe" : "Masquer le mot de passe"
    );
    toggle.innerHTML = `<i data-lucide="${visible ? "eye" : "eye-off"}"></i>`;

    if (window.lucide) {
      lucide.createIcons();
    }

    input.focus();
  });

  if (window.lucide) {
    lucide.createIcons();
  }
}

function validatePasswordInput(input) {
  const value = input.value;

  if (value.length < PASSWORD_MIN_LENGTH) {
    setFieldMessage(
      input,
      `Le mot de passe doit contenir au moins ${PASSWORD_MIN_LENGTH} caractères.`,
      "error"
    );
    input.focus();
    return false;
  }

  if (value.length > PASSWORD_MAX_LENGTH) {
    setFieldMessage(
      input,
      `Le mot de passe ne peut pas dépasser ${PASSWORD_MAX_LENGTH} caractères.`,
      "error"
    );
    input.focus();
    return false;
  }

  if (!/[0-9]/.test(value)) {
    setFieldMessage(input, "Ajoute au moins un chiffre au mot de passe.", "error");
    input.focus();
    return false;
  }

  return true;
}

async function submitRegistration({
  form,
  formData,
  submitButton,
  onSuccess
}) {
  const codeField = form.querySelector(".registration-code-field");
  const codeInput = form.querySelector(".registration-code-input");
  const profile = JSON.parse(formData.get("profile"));

  try {
    form._registrationSubmitting = true;
    form._updateRegistrationSubmitState?.();

    if (!form._registrationWaitingForCode) {
      submitButton.textContent = "Envoi du code...";
      form._syncRegistrationFields?.();
      const revisions = { ...form._registrationRequestIds };
      await sendRegistrationVerificationCode({
        form,
        mail: profile.mail,
        pseudo: profile.pseudo,
        password: profile.password,
        phone: profile.phone
      });

      form._syncRegistrationFields?.();
      if (Object.keys(revisions).some((field) =>
        revisions[field] !== form._registrationRequestIds[field]
      )) {
        submitButton.textContent = form._registrationOriginalButtonText;
        return;
      }
      form._registrationWaitingForCode = true;
      form._registrationSubmitting = false;
      codeField.hidden = false;
      setFieldMessage(codeInput, `Code envoyé à ${profile.mail}.`, "success");
      submitButton.textContent = "Valider le code";
      form._updateRegistrationSubmitState?.();
      codeInput.focus();
      return;
    }

    submitButton.textContent = "Vérification...";
    const verificationToken = await verifyRegistrationCode({
      mail: profile.mail,
      code: codeInput.value.trim()
    });

    formData.append("verificationToken", verificationToken);
    submitButton.textContent = "Création...";

    const response = await fetch(`${API_URL}/api/register`, {
      method: "POST",
      body: formData
    });
    const data = await response.json();

    if (!response.ok || !data.success || !data.profile) {
      applyRegistrationFieldErrors(form, data.fieldErrors || {});
      throw new Error(data.message || "Création impossible.");
    }

    if (data.sessionToken && window.SonaraSession) {
      window.SonaraSession.persist(
        data.sessionToken,
        data.profile
      );
    } else {
      localStorage.setItem(
        "sonaraProfile",
        JSON.stringify(data.profile)
      );
      localStorage.setItem(
        "sonaraProfileCreated",
        "true"
      );
    }

    // L'inscription venait auparavant de rediriger immédiatement, alors que
    // le tracker ne reliait le compte qu'au prochain polling (2 s). La page
    // pouvait donc disparaître avant l'attribution. On utilise ici le tracker
    // existant et on attend sa liaison, sans rendre l'inscription dépendante
    // du tracking en cas d'indisponibilité.
    try {
      if (window.SonaraOrganicAttribution?.linkCurrentAccount) {
        await Promise.race([
          window.SonaraOrganicAttribution.linkCurrentAccount(),
          new Promise((resolve) => window.setTimeout(() => resolve(false), 2500))
        ]);
      }
    } catch (trackingError) {
      console.warn("Attribution acquisition non bloquante :", trackingError);
    }

    onSuccess(data);
  } catch (error) {
    console.error("ERREUR BACKEND :", error);

    if (form._registrationWaitingForCode) {
      setFieldMessage(codeInput, error.message || "Code incorrect ou expiré.", "error");
      codeField.hidden = false;
      submitButton.textContent = "Valider le code";
    } else {
      const mailInput = form.querySelector(".mail-input");
      setFieldMessage(mailInput, error.message || "Impossible d'envoyer le code.", "error");
      submitButton.textContent = form._registrationOriginalButtonText || "Créer mon compte";
    }
  } finally {
    form._registrationSubmitting = false;
    form._updateRegistrationSubmitState?.();
  }
}

function renderChoicePage() {
  chaosPage.innerHTML = `

  <section class="btn-login">
  <button class="login-btn"><i data-lucide="log-in"></i><span>Se connecter</span></button>
  </section>

<section class="chaos-hero">

<h1> Bienvenue sur Sonara Pack </h1>

<p>
Choisis comment tu veux utiliser la plateforme.
</p>
</section>


<section class="beta-access">
  <button type="button" class="login-btn beta-access-open" aria-haspopup="dialog" aria-controls="beta-entrance-notice">Compte bêta <span>· Sans inscription</span></button>
</section>
<dialog id="beta-entrance-notice" class="beta-welcome-dialog" aria-labelledby="beta-entrance-title" aria-describedby="beta-entrance-description">
  <section class="pre-v1-commercial-notice show beta-welcome beta-entrance-notice">
    <div class="pre-v1-commercial-notice-card">
      <button type="button" class="pre-v1-commercial-notice-close" aria-label="Fermer la notice" autofocus>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
        </button>
      <div class="pre-v1-commercial-notice-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="M12 9v4m0 4h.01M10.3 4.9 2.8 18A1.3 1.3 0 0 0 4 20h16a1.3 1.3 0 0 0 1.2-2L13.7 4.9a2 2 0 0 0-3.4 0z"/></svg>
        </div>
      <span class="pre-v1-commercial-notice-eyebrow">Notice d’avertissement</span>
      <h2 id="beta-entrance-title">Essayez Sonara Pack sans inscription</h2>
      <div id="beta-entrance-description" class="pre-v1-commercial-notice-copy">
        <p><strong>Ce que vous allez voir.</strong> Découvrez le catalogue réel de Sonara Pack, les extraits, Explorer et le parcours artiste sans inscription.</p>
        <p><strong>Ce que vous pouvez essayer.</strong> L’espace « Créer » propose une simulation du tableau de bord et du système de licences. Ici, vous ne pouvez ni télécharger ni publier de pack.</p>
        <p><strong>Pour télécharger.</strong> Créez un compte ou connectez-vous. Votre compte permet de retrouver le téléchargement en cas de fraude ou de signalement.</p>
        <p class="beta-welcome-history">Vous pouvez explorer le catalogue sans compte. La Bibliothèque contient un morceau de démonstration.</p>
        <p>Le mode bêta sera retiré au lancement de la V1 officielle.</p>
      </div>
      <a class="login-btn beta-access-continue" href="/app/pages/growth/beta-guest.html#accueil">Explorer Sonara Pack</a>
    </div>
  </section>
</dialog>

<section class="chaos-page">

<button class="chaos-card user-card" data-role="user">
<i data-lucide="shopping-bag"></i>
<h2>Utilisateur</h2>

<p>
Acheter, découvrir et télécharger des packs.
 </p>

 </button>

<button class="chaos-card artist-card" data-role="artist">
<i data-lucide="music-2"></i>
<h2> Artist</h2>

<p>
 Publier des packs et vendre tes créations
 </p>

 </button>

 <button class="chaos-card both-card" data-role="both">
    <i data-lucide="layers-3"></i>
    <h2> Les deux</h2>

    <p>
     Acheter des packs et publier des packs sur la plateforme. 
    </p>
</button>
</section>
</section>


`;

if (window.lucide) {
  lucide.createIcons();
}

const btnLogin = document.querySelector(".login-btn")

btnLogin.addEventListener("click", () =>{
  renderLogin();
})

const betaEntrance = chaosPage.querySelector("#beta-entrance-notice");
const openBetaEntrance = chaosPage.querySelector(".beta-access-open");
openBetaEntrance.addEventListener("click", () => betaEntrance.showModal());
betaEntrance.querySelector(".pre-v1-commercial-notice-close").addEventListener("click", () => betaEntrance.close());
betaEntrance.querySelector(".beta-access-continue").addEventListener("click", () => betaEntrance.close());
betaEntrance.addEventListener("close", () => openBetaEntrance.focus({ preventScroll:true }));

  const btnCardChoice = document.querySelector(".chaos-card");

  const choiceCard = document.querySelectorAll(".chaos-card");

  choiceCard.forEach((card) => {
    card.addEventListener("click", () => {
      const role = card.dataset.role;

      if (role === "user") {
        renderUserForm();
      }

      function renderUserForm() {
        chaosPage.innerHTML = `
            <section class="form-page"> 
            <button class="back-btn"> Retour</button>

            <h1>Profil Utilisateur </h1>
            <p> Crée ton compte pour acheter, télécharger et retrouver tes packs. </p>

            <form class="user-form">
              <input type="text" placeholder="Prénom"  class="formulaire firstname-input" required>
              <input type="text" placeholder="Nom" class="formulaire lastname-input" required>
              <label class="birthdate-field-label">Date de naissance</label>
              <input type="date" class="formulaire date-input" required
            aria-label="Date de naissance"
            title="Date de naissance">
              <input type="email" placeholder="Email" class="formulaire mail-input" required>
              <input type="password" placeholder="Mot de passe" class="formulaire password-input" minlength="8" maxlength="128" required>
              <input type="tel" placeholder="Téléphone facultatif" class="formulaire phone-input" inputmode="numeric" pattern="[0-9]+">
               <input type="text" placeholder="Nom d’artiste"class="formulaire pseudo-input"  required>

                   <div class="profile-upload">
    <div class="profile-avatar-upload">
    <i data-lucide="user" class="user-icon"></i>
        <i data-lucide="camera" class="camera-icon"></i>
    </div>

    <p>Choisir une photo de profil</p>

    <input
        type="file"
        id="imageProfile"
        name="imageProfile"
        accept="image/*"
        hidden
        required
    >
</div>
     
              <button type="submit" class="create-profil-user">Crée mon compte </button>
            </form>
            </section>
            `;

        if (window.lucide) {
          lucide.createIcons();
        }


        const avatarUpload = document.querySelector(".profile-avatar-upload");
        const imageProfileInput = document.getElementById("imageProfile");
        const userIcon = document.querySelector(".user-icon");
        const cameraIcon = document.querySelector(".camera-icon");

        let previewImage = null;

        avatarUpload.addEventListener("click", () => {
          imageProfileInput.click();
        });

        imageProfileInput.addEventListener("change", () => {
          const file = imageProfileInput.files[0];

          if (!file) return;

          if (!file.type.startsWith("image/")) {
            showInscriptionPopup({
              title: "Fichier invalide",
              message: "Choisissez une image uniquement.",
              type: "warning"
            });
            imageProfileInput.value = "";
            return;
          }

          const imageUrl = URL.createObjectURL(file);

          if (!previewImage) {
            previewImage = document.createElement("img");
            previewImage.classList.add("artist-preview");
            avatarUpload.appendChild(previewImage);
          }

          previewImage.src = imageUrl;

          userIcon.style.opacity = "0";
          cameraIcon.style.display = "none";
        });

        const userForm = document.querySelector(".user-form");
        setupPasswordExperience(userForm);
        setupRegistrationSubmitProtection(
          userForm,
          ".create-profil-user"
        );

        const firstnameInput = document.querySelector(".firstname-input");
        const lastnameInput = document.querySelector(".lastname-input");
        const dateInput = document.querySelector(".date-input");
        const mailInput = document.querySelector(".mail-input");
        const passwordInput = document.querySelector(".password-input");
        const telInput = document.querySelector(".phone-input")
        const pseudo = document.querySelector(".pseudo-input");


        userForm.addEventListener("submit", async (e) => {
          e.preventDefault();

          if (!validatePasswordInput(passwordInput)) return;


          const profile = {
            firstname: firstnameInput.value,
            lastname: lastnameInput.value,
            date: dateInput.value,
            mail: mailInput.value,
            password: passwordInput.value,
            phone: telInput.value,
            pseudo: pseudo.value,
            role: "user",
            status: "approved",
            imageProfile: null,
            createdAt: new Date().toISOString()

          };


          const formData = new FormData();

          formData.append("profile", JSON.stringify(profile));

          const imageProfileInput = document.getElementById("imageProfile");

          if (imageProfileInput && imageProfileInput.files[0]) {
            formData.append("imageProfile", imageProfileInput.files[0]);
          }
          await submitRegistration({
            form: userForm,
            formData,
            submitButton: document.querySelector(".create-profil-user"),
            onSuccess: (data) => {
              navigateAfterSuccessfulAuth(data.profile);
            }
          });

        });

        document.querySelector(".back-btn").addEventListener("click", renderChoicePage)
      }



      if (role === "artist") {
        renderArtistForm();
      }

      function renderArtistForm() {
        chaosPage.innerHTML = `
    <section class="form-page">
      <button class="back-btn">Retour</button>

      <h1>Profil artiste</h1>
      <p>Crée ton profil artiste pour publier et vendre tes packs.</p>

      <form class="artist-form">
        <input type="text" placeholder="Prénom" class="formulaire firstname-input" required>
        <input type="text" placeholder="Nom" class="formulaire lastname-input" required>
        <label class="birthdate-field-label">Date de naissance</label>
        <input type="date" class="formulaire date-input"  required
            aria-label="Date de naissance"
            title="Date de naissance">
        <input type="text" placeholder="Adresse complète" class="formulaire adress-input" required>
        <input type="email" placeholder="Email" class="formulaire mail-input" required>
        <input type="password" placeholder="Mot de passe"class="formulaire password-input" minlength="8" maxlength="128" required>
        <input type="tel" placeholder="Téléphone" class="formulaire phone-input" inputmode="numeric" pattern="[0-9]+"  required>
        <input type="text" placeholder="Nom d’artiste"class="formulaire pseudo-input"  required>
   
            
        <div class="profile-upload">
    <div class="profile-avatar-upload">
    <i data-lucide="user" class="user-icon"></i>
        <i data-lucide="camera" class="camera-icon"></i>
    </div>

    <p>Choisir une photo de profil</p>

    <input
        type="file"
        class="profile-image-input"
        name="imageProfile"
        accept="image/*"
        hidden
        required
    >
</div>

        <label class="checkbox-line">
          <input type="checkbox" required>
          Je confirme être majeur pour commencer a vendre
        </label>

        <label class="checkbox-line">
          <input type="checkbox" required >
          Je confirme posséder les droits des sons que je publierai
        </label>

        <button type="submit" class="create-profil-artist">Créer mon compte</button>
      </form>
    </section>
  `;

        if (window.lucide) {
          lucide.createIcons();
        }


        const avatarUpload = document.querySelector(".profile-avatar-upload");
     const imageProfileInput = document.querySelector(".profile-image-input");
        const userIcon = document.querySelector(".user-icon");
        const cameraIcon = document.querySelector(".camera-icon");

        let previewImage = null;

        avatarUpload.addEventListener("click", () => {
          imageProfileInput.click();
        });

        imageProfileInput.addEventListener("change", () => {
          const file = imageProfileInput.files[0];

          if (!file) return;

          if (!file.type.startsWith("image/")) {
            showInscriptionPopup({
              title: "Fichier invalide",
              message: "Choisissez une image uniquement.",
              type: "warning"
            });
            imageProfileInput.value = "";
            return;
          }

          const imageUrl = URL.createObjectURL(file);

          if (!previewImage) {
            previewImage = document.createElement("img");
            previewImage.classList.add("artist-preview");
            avatarUpload.appendChild(previewImage);
          }

          previewImage.src = imageUrl;

          userIcon.style.opacity = "0";
          cameraIcon.style.display = "none";
        });
        const artistForm = document.querySelector(".artist-form");
        setupPasswordExperience(artistForm);
        setupRegistrationSubmitProtection(
          artistForm,
          ".create-profil-artist"
        );


        const firstnameInput = document.querySelector(".firstname-input");
        const lastnameInput = document.querySelector(".lastname-input");
        const dateInput = document.querySelector(".date-input");
        const adressInput = document.querySelector(".adress-input")
        const mailInput = document.querySelector(".mail-input");
        const passwordInput = document.querySelector(".password-input");
        const telInput = document.querySelector(".phone-input");
        const pseudo = document.querySelector(".pseudo-input");
        const siretInput = document.querySelector(".siret-input")



        artistForm.addEventListener("submit", async (e) => {
          e.preventDefault();

          if (!validatePasswordInput(passwordInput)) return;



          const profile = {
            firstname: firstnameInput.value,
            lastname: lastnameInput.value,
            date: dateInput.value,
            mail: mailInput.value,
            password: passwordInput.value,
            phone: telInput.value,
            pseudo: pseudo.value,
            role: "artist",
            status: "pending",
            createdAt: new Date().toISOString()
          };

           const imageProfileInput = document.querySelector(".profile-image-input");
          const imageProfileFile = imageProfileInput.files[0];

          const formData = new FormData();

          formData.append("profile", JSON.stringify(profile));

          if (imageProfileFile) {
            formData.append("imageProfile", imageProfileFile);
          }
          await submitRegistration({
            form: artistForm,
            formData,
            submitButton: document.querySelector(".create-profil-artist"),
            onSuccess: (data) => {
              if (data.stripeOnboardingUrl) {
                window.location.href = data.stripeOnboardingUrl;
                return;
              }

              navigateAfterSuccessfulAuth(data.profile);
            }
          });
        });

        document.querySelector(".back-btn").addEventListener("click", renderChoicePage);
      }

      if (role === "both") {
        renderBothForm();
      }


      function renderBothForm() {
        chaosPage.innerHTML = `
    <section class="form-page">
    <button class="back-btn">Retour</button>

      <h1>Profil complet</h1>
      <p>Crée un compte utilisateur + artiste.</p>

      <form class="both-form">
        <input type="text" placeholder="Prénom"  class="formulaire firstname-input" required>
        <input type="text" placeholder="Nom" class="formulaire lastname-input" required>
        <label class="birthdate-field-label">Date de naissance</label>
        <input type="date" class="formulaire date-input" required
            aria-label="Date de naissance"
            title="Date de naissance">
        <input type="text" placeholder="Adresse complète" class="formulaire adress-input" required>
        <input type="email" placeholder="Email" class="formulaire mail-input" required>
        <input type="password" placeholder="Mot de passe" class="formulaire password-input" minlength="8" maxlength="128" required>
        <input type="tel" placeholder="Téléphone" class="formulaire phone-input" inputmode="numeric" pattern="[0-9]+" required>
        <input type="text" placeholder="Nom d’artiste" class="formulaire pseudo-input" required>
   
        <div class="profile-upload">
    <div class="profile-avatar-upload">
       <i data-lucide="user" class="user-icon"></i>
        <i data-lucide="camera" class="camera-icon"></i>
    </div>

    <p>Choisir une photo de profil</p>

    <input
        type="file"
        class="profile-image-input"
        name="imageProfile"
        accept="image/*"
        hidden
     required
     >
</div>

        <label class="checkbox-line">
          <input type="checkbox" required>
          Je confirme être majeur pour commencer a vendre
        </label>

        <label class="checkbox-line">
          <input type="checkbox" required>
          Je suis consentent a vendre mes fichiers sons 
        </label>

        <button type="submit" class="create-profil-both">Créer mon compte</button>
      </form>
    </section>
  `;

        if (window.lucide) {
          lucide.createIcons();
        }

        const avatarUpload = document.querySelector(".profile-avatar-upload");
          const imageProfileInput = document.querySelector(".profile-image-input");
        const userIcon = document.querySelector(".user-icon");
        const cameraIcon = document.querySelector(".camera-icon");

        let previewImage = null;

        avatarUpload.addEventListener("click", () => {
          imageProfileInput.click();
        });

        imageProfileInput.addEventListener("change", () => {
          const file = imageProfileInput.files[0];

          if (!file) return;

          if (!file.type.startsWith("image/")) {
            showInscriptionPopup({
              title: "Fichier invalide",
              message: "Choisissez une image uniquement.",
              type: "warning"
            });
            imageProfileInput.value = "";
            return;
          }

          const imageUrl = URL.createObjectURL(file);

          if (!previewImage) {
            previewImage = document.createElement("img");
            previewImage.classList.add("artist-preview");
            avatarUpload.appendChild(previewImage);
          }

          previewImage.src = imageUrl;

          userIcon.style.opacity = "0";
          cameraIcon.style.display = "none";
        });
        const bothForm = document.querySelector(".both-form")
        setupPasswordExperience(bothForm);
        setupRegistrationSubmitProtection(
          bothForm,
          ".create-profil-both"
        );

        const firstnameInput = document.querySelector(".firstname-input");
        const lastnameInput = document.querySelector(".lastname-input");
        const dateInput = document.querySelector(".date-input");
        const adressInput = document.querySelector(".adress-input")
        const mailInput = document.querySelector(".mail-input");
        const passwordInput = document.querySelector(".password-input");
        const telInput = document.querySelector(".phone-input");
        const pseudo = document.querySelector(".pseudo-input");
        



        bothForm.addEventListener("submit", async (e) => {
          e.preventDefault();

          if (!validatePasswordInput(passwordInput)) return;

          const profile = {
            firstname: firstnameInput.value,
            lastname: lastnameInput.value,
            date: dateInput.value,
            mail: mailInput.value,
            password: passwordInput.value,
            phone: telInput.value,
            pseudo: pseudo.value,
            role: "both",
            status: "pending",
            createdAt: new Date().toISOString()
          };

           const imageProfileInput = document.querySelector(".profile-image-input");
          const imageProfileFile = imageProfileInput.files[0];

          const formData = new FormData();

          formData.append("profile", JSON.stringify(profile));

          if (imageProfileFile) {
            formData.append("imageProfile", imageProfileFile);
          }
          await submitRegistration({
            form: bothForm,
            formData,
            submitButton: document.querySelector(".create-profil-both"),
            onSuccess: (data) => {
              if (data.stripeOnboardingUrl) {
                window.location.href = data.stripeOnboardingUrl;
                return;
              }

              navigateAfterSuccessfulAuth(data.profile);
            }
          });

        });

        document.querySelector(".back-btn").addEventListener("click", renderChoicePage);
      }
    });
  });
}

function renderPasswordReset(initialMail = "") {
  chaosPage.innerHTML = `
    <section class="btn-login"><button type="button" class="password-reset-back login-btn">Retour à la connexion</button></section>
    <section class="form">
      <section class="chaos-hero">
        <h1>Mot de passe oublié ?</h1>
        <p>Recevez un code par e-mail pour choisir un nouveau mot de passe.</p>
      </section>
      <form class="form-login password-reset-form">
        <label>Adresse e-mail
          <input type="email" name="mail" autocomplete="email" required maxlength="254" aria-describedby="reset-mail-error"><small id="reset-mail-error" hidden>Entre une adresse e-mail valide, par exemple nom@exemple.fr.</small>
        </label>
        <fieldset hidden>
          <label>Code reçu par e-mail
            <input name="code" type="text" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code">
          </label>
          <label>Nouveau mot de passe
            <span class="reset-password-wrap"><input id="reset-field-password" name="password" type="password" minlength="8" maxlength="128" autocomplete="new-password" aria-describedby="password-reset-hint reset-password-error"><button type="button" class="reset-eye" data-reset-eye="password" data-subject="le nouveau mot de passe" aria-controls="reset-field-password" aria-pressed="false" aria-label="Afficher le nouveau mot de passe"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path class="reset-eye-on" d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"/><circle class="reset-eye-on" cx="12" cy="12" r="2.5"/><path class="reset-eye-off" d="M3 3l18 18M10 6.2C16 5 20.5 9.5 22 12a17 17 0 0 1-3.4 3.8M6.3 7.6A17 17 0 0 0 2 12c2 3.4 6 6 10 6 1.3 0 2.5-.2 3.6-.6"/></svg></button></span>
          </label>
          <small id="password-reset-hint">8 caractères minimum, dont un chiffre.</small><small id="reset-password-error" class="password-reset-error" role="status" hidden></small>
          <label>Confirmer le mot de passe
            <span class="reset-password-wrap"><input id="reset-field-confirm" name="confirm" type="password" minlength="8" maxlength="128" autocomplete="new-password" aria-describedby="reset-confirm-error"><button type="button" class="reset-eye" data-reset-eye="confirm" data-subject="la confirmation du mot de passe" aria-controls="reset-field-confirm" aria-pressed="false" aria-label="Afficher la confirmation du mot de passe"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path class="reset-eye-on" d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"/><circle class="reset-eye-on" cx="12" cy="12" r="2.5"/><path class="reset-eye-off" d="M3 3l18 18M10 6.2C16 5 20.5 9.5 22 12a17 17 0 0 1-3.4 3.8M6.3 7.6A17 17 0 0 0 2 12c2 3.4 6 6 10 6 1.3 0 2.5-.2 3.6-.6"/></svg></button></span>
          </label>
          <small id="reset-confirm-error" class="password-reset-error" role="status" hidden></small><button type="button" class="password-reset-link" data-resend>Renvoyer le code</button>
        </fieldset>
        <button type="submit" class="login password-reset-submit" disabled>Envoyer un code</button>
        <p role="status" aria-live="polite"></p>
      </form>
    </section>
  `;

  const form = chaosPage.querySelector(".password-reset-form");
  const { mail, code, password, confirm } = form.elements;
  const details = form.querySelector("fieldset");
  const submit = form.querySelector("[type=submit]");
  const resend = form.querySelector("[data-resend]");
  const status = form.querySelector("[role=status]");
  mail.value = initialMail;
  mail.focus();
  let complete = false;
  let busy = false;
  let edited = false;
  const mailError = form.querySelector("#reset-mail-error");
  const passwordError = form.querySelector("#reset-password-error");
  const confirmError = form.querySelector("#reset-confirm-error");
  let rejectedPassword = false;
  let previousPasswordValue = password.value;
  let previousCodeValue = code.value;
  let verifiedCandidate = false;
  let lastPreview = null;
  let previewTimer;
  let previewRevision = 0;
  let codeRejected = false;
  function cancelPreview() {
    clearTimeout(previewTimer);
    previewRevision++;
    lastPreview = null;
  }
  function scheduleCandidatePreview() {
    const candidate = password.value;
    const pin = code.value;
    if (busy || rejectedPassword || verifiedCandidate || codeRejected ||
        candidate.length < 8 || candidate.length > 128 || !/\d/.test(candidate) ||
        !/^\d{6}$/.test(pin)) return;
    if (lastPreview?.candidate === candidate && lastPreview?.pin === pin) return;
    lastPreview = { candidate, pin };
    const revision = ++previewRevision;
    previewTimer = setTimeout(async () => {
      if (!form.isConnected || complete || busy || revision !== previewRevision) return;
      try {
        await post("check", { mail: mail.value, code: pin, password: candidate });
        if (form.isConnected && !complete && !busy && candidate === password.value && pin === code.value && revision === previewRevision)
          verifiedCandidate = true;
      } catch (error) {
        if (!form.isConnected || complete || busy || candidate !== password.value || pin !== code.value || revision !== previewRevision) return;
        if (error.reason === "PASSWORD_REUSED") rejectedPassword = true;
        if (error.reason === "RESET_CODE_INVALID") {
          codeRejected = true;
          code.setAttribute("aria-invalid", "true");
          status.dataset.tone = "error";
          status.textContent = error.message;
        }
      }
      if (revision === previewRevision && form.isConnected && !complete && !busy) syncNewPassword();
    }, 500);
  }
  const eyeButtons = [...form.querySelectorAll("[data-reset-eye]")];
  const setEye = (button, visible) => {
    const input = form.elements[button.dataset.resetEye];
    input.type = visible ? "text" : "password";
    button.setAttribute("aria-pressed", String(visible));
    button.setAttribute("aria-label", (visible ? "Masquer " : "Afficher ") + button.dataset.subject);
  };
  eyeButtons.forEach(button => button.addEventListener("click", () => {
    setEye(button, button.getAttribute("aria-pressed") !== "true");
  }));
  function showFieldError(input, messageNode, message) {
    input.setAttribute("aria-invalid", String(Boolean(message)));
    messageNode.textContent = message;
    messageNode.hidden = !message;
  }
  function syncNewPassword() {
    const value = password.value;
    if (value !== previousPasswordValue || code.value !== previousCodeValue) {
      if (code.value !== previousCodeValue) {
        codeRejected = false;
        code.setAttribute("aria-invalid", "false");
        if (status.dataset.tone === "error") { status.textContent = ""; delete status.dataset.tone; }
      }
      previousCodeValue = code.value;
      verifiedCandidate = false;
      cancelPreview();
      rejectedPassword = false;
      previousPasswordValue = value;
    }
    const valid = value.length >= 8 && value.length <= 128 && /\d/.test(value);
    if (value) form.querySelector("#password-reset-hint").hidden = true;
    const message = rejectedPassword ? "Ce mot de passe a déjà été utilisé. Choisis-en un nouveau."
      : value && !valid ? "Mot de passe incomplet." : "";
    const acceptedFormat = valid && !rejectedPassword;
    showFieldError(password, passwordError, message);
    password.dataset.passwordState = acceptedFormat && verifiedCandidate ? "valid" : "";
    return acceptedFormat;
  }
  function syncConfirmation() {
    const matches = confirm.value === password.value;
    showFieldError(confirm, confirmError, confirm.value && !matches ? "Les deux mots de passe ne correspondent pas." : "");
    confirm.dataset.passwordState = matches && confirm.value && confirm.value.length >= 8 && /\d/.test(confirm.value) ? "valid" : "";
    return matches;
  }
  const syncPasswordFields = () => {
    if (details.hidden || complete) return;
    syncNewPassword();
    syncConfirmation();
    scheduleCandidatePreview();
  };
  for (const event of ["input", "change", "focusin", "focusout", "animationstart"]) {
    form.addEventListener(event, syncPasswordFields);
  }
  const autofillCheck = setInterval(() => {
    if (!form.isConnected || complete) { clearInterval(autofillCheck); return; }
    if (document.hasFocus()) syncPasswordFields();
  }, 300);
  function syncResetEmail(markEdited = false) {
    if (markEdited) edited = true;
    const value = mail.value.trim();
    const valid = mail.validity.valid && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    const invalid = details.hidden && !complete && edited && value.length > 0 && !valid;
    mailError.hidden = !invalid;
    mail.setAttribute("aria-invalid", String(invalid));
    submit.disabled = busy || (!complete && details.hidden && !valid);
    resend.disabled = busy;
    return valid;
  }
  for (const event of ["input", "change", "blur"]) {
    mail.addEventListener(event, () => syncResetEmail(true));
  }
  for (const delay of [0, 120, 400, 900, 1600]) {
    setTimeout(() => { if (form.isConnected) syncResetEmail(); }, delay);
  }
  syncResetEmail();

  async function post(stage, body) {
    const response = await fetch(API_URL + "/api/auth/password-reset/" + stage, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok || !data.success) {
      const error = new Error(data.message || "Impossible de poursuivre. Réessayez.");
      error.reason = data.reason;
      throw error;
    }
    return data;
  }

  async function sendCode() {
    const data = await post("start", { mail: mail.value });
    status.textContent = data.message;
    details.hidden = false;
    mail.readOnly = true;
    code.required = password.required = confirm.required = true;
    submit.textContent = "Réinitialiser le mot de passe";
    code.value = "";
    syncNewPassword();
    code.focus();
  }

  async function run(action) {
    if (busy) return;
    cancelPreview();
    busy = true;
    syncResetEmail();
    status.textContent = ""; delete status.dataset.tone;
    try {
      await action();
    } catch (error) {
      if (error.reason === "PASSWORD_REUSED" || error.message === "Choisissez un mot de passe différent de l'ancien.") {
        rejectedPassword = true;
        syncNewPassword();
        password.focus();
        return;
      }
      status.dataset.tone = "error";
      status.textContent = error instanceof TypeError || error instanceof SyntaxError
        ? "Le service est indisponible. Réessayez dans un instant."
        : error.message;
    } finally {

      busy = false; syncResetEmail();
    }
  }

  chaosPage.querySelector(".password-reset-back").addEventListener("click", renderLogin);
  resend.addEventListener("click", () => run(sendCode));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (complete) return renderLogin();
    if (details.hidden) { if (syncResetEmail(true)) return run(sendCode); return; }
    if (!syncNewPassword()) { password.focus(); return; }
    if (!syncConfirmation()) {
      confirm.focus();
      return;
    }
    run(async () => {
      const data = await post("finish", { mail: mail.value, code: code.value, password: password.value });
      status.dataset.tone = "success"; status.textContent = data.message;
      code.value = password.value = confirm.value = "";
      eyeButtons.forEach(button => { setEye(button, false); button.hidden = true; });
      code.closest("label").hidden = true;
      resend.hidden = true;
      details.disabled = true;
      password.dataset.passwordState = confirm.dataset.passwordState = "valid";
      showFieldError(password, passwordError, "");
      showFieldError(confirm, confirmError, "");
      complete = true;
      submit.textContent = "Revenir à la connexion";
      window.setTimeout(() => { if (form.isConnected && complete) renderLogin(); }, 1800);
    });
  });
}

function renderLogin(loginRole) {
  if (!["user", "artist", "both"].includes(loginRole)) {
    chaosPage.innerHTML = `
      <section class="btn-login"><button type="button" class="login-btn" data-login-back>Retour</button></section>
      <section class="chaos-hero"><h1>Vous étiez utilisateur, artiste ou les deux&nbsp;?</h1></section>
      <section class="chaos-page">
        <button type="button" class="chaos-card user-card" data-login-role="user"><i data-lucide="shopping-bag"></i><h2>Utilisateur</h2></button>
        <button type="button" class="chaos-card artist-card" data-login-role="artist"><i data-lucide="music-2"></i><h2>Artiste</h2></button>
        <button type="button" class="chaos-card both-card" data-login-role="both"><i data-lucide="layers-3"></i><h2>Les deux</h2></button>
      </section>`;
    window.lucide?.createIcons();
    chaosPage.querySelector("[data-login-back]").addEventListener("click", renderChoicePage);
    chaosPage.querySelectorAll("[data-login-role]").forEach(button => {
      button.addEventListener("click", () => renderLogin(button.dataset.loginRole));
    });
    return;
  }
  const phoneRequired = loginRole !== "user";
  const loginRoleLabel = { user: "Utilisateur", artist: "Artiste", both: "Les deux" }[loginRole];
  chaosPage.innerHTML = `
  <div class="login-recovery-actions">
  <button type="button" class="login-recovery-trigger" data-password-reset>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="8" cy="8" r="4.25"/><path d="m11 11 8 8m-3-3 2-2m-5-1 2-2" stroke-linecap="round"/></svg>
    <span>Mot de passe oublié ?</span>
  </button>
  <button type="button" class="login-recovery-trigger" data-change-login-role>${loginRoleLabel} · Changer</button>
  </div>
  <section class="btn-login">
  <button class="login-btn"><i data-lucide="user-plus"></i><span>S'inscrire</span></button>
  </section>

  <section class="form">

  <section class="chaos-hero">

<h1> Ravis de vous revoirs </h1>

<p>
Connectez-vous à votre compte Sonara Pack.
</p>
</section>

<section class="form-login">
   <input type="email" placeholder="Email" class="formulaire mail-input" autocomplete="email" required>
        <input type="password" placeholder="Mot de passe" class="formulaire password-input" minlength="8" maxlength="128" autocomplete="current-password" required>
        <input type="tel" placeholder="${phoneRequired ? "Téléphone obligatoire" : "Téléphone (facultatif)"}" class="formulaire phone-input" autocomplete="tel" ${phoneRequired ? "required" : ""}>
</section>
             <button type="submit" class="login" disabled>Envoyer le code de vérification</button>
            </form>
</section>

  `;

  if (window.lucide) {
    lucide.createIcons();
  }

  chaosPage.querySelector("[data-change-login-role]").addEventListener("click", () => renderLogin());
  const loginForm = document.querySelector(".form-login");
  setupPasswordExperience(loginForm);

  const inscriptionBtn = document.querySelector(".login-btn");
  const loginBtn = document.querySelector(".login");
  const mailInput = loginForm.querySelector(".mail-input");
  const passwordInput = loginForm.querySelector(".password-input");
  const phoneInput = loginForm.querySelector(".phone-input");
  chaosPage.querySelector("[data-password-reset]").addEventListener("click", () => renderPasswordReset(mailInput.value));

  const codeField = document.createElement("div");
  codeField.className = "registration-validation-field login-code-field";
  codeField.hidden = true;
  codeField.innerHTML = `
    <input type="text" class="formulaire login-code-input" placeholder="Code à 6 chiffres" inputmode="numeric" maxlength="6" autocomplete="one-time-code">
    <p class="field-message" data-for="login-verification-code"></p>
  `;
  loginForm.appendChild(codeField);

  const codeInput = codeField.querySelector(".login-code-input");
  let waitingForCode = false;
  let submitting = false;
  let liveChecks = { mail: false, password: false, phone: false, role: false, pending: false };

  const resetCodeStep = () => {
    if (!waitingForCode) return;
    waitingForCode = false;
    codeField.hidden = true;
    codeInput.value = "";
    setFieldMessage(codeInput);
    loginBtn.textContent = "Envoyer le code de vérification";
  };

  const updateLoginButtonState = () => {
    const credentialsReady = Boolean(
      mailInput.value.trim() &&
      mailInput.checkValidity() &&
      passwordInput.value.length >= PASSWORD_MIN_LENGTH &&
      passwordInput.value.length <= PASSWORD_MAX_LENGTH &&
      liveChecks.mail &&
      liveChecks.password &&
      liveChecks.phone &&
      liveChecks.role &&
      (!phoneRequired || Boolean(normalizeLoginPhone(phoneInput.value))) &&
      !liveChecks.pending
    );

    loginBtn.disabled = submitting || (
      waitingForCode
        ? !/^\d{6}$/.test(codeInput.value.trim())
        : !credentialsReady
    );
  };

  const liveVerifier = createLoginLiveVerifier({
    loginRole,
    mailInput,
    passwordInput,
    phoneInput,
    setMessage: setFieldMessage,
    onStateChange: (nextState) => {
      liveChecks = nextState;
      updateLoginButtonState();
    }
  });

  [mailInput, passwordInput, phoneInput].forEach((input) => {
    input.addEventListener("input", () => {
      resetCodeStep();
      liveVerifier.schedule();
      updateLoginButtonState();
    });
  });

  codeInput.addEventListener("input", () => {
    codeInput.value = codeInput.value.replace(/\D/g, "").slice(0, 6);
    setFieldMessage(codeInput);
    updateLoginButtonState();
  });

  inscriptionBtn.addEventListener(
    "click",
    renderChoicePage
  );

  loginBtn.addEventListener("click", async (event) => {
    event.preventDefault();

    const mail = mailInput.value.trim();
    const password = passwordInput.value;
    const phone = phoneInput.value.trim();

    if (!mail || !mailInput.checkValidity() || password.length < PASSWORD_MIN_LENGTH || !liveChecks.phone) {
      if (!mail || !mailInput.checkValidity()) {
        setFieldMessage(mailInput, "Adresse e-mail valide obligatoire.", "error");
      }
      if (password.length < PASSWORD_MIN_LENGTH) {
        setFieldMessage(passwordInput, `${PASSWORD_MIN_LENGTH} caractères minimum`, "error");
      }
      if (!liveChecks.phone) {
        setFieldMessage(phoneInput, "Vérifiez le téléphone : il est obligatoire pour les comptes artistes.", "error");
      }
      updateLoginButtonState();
      return;
    }

    try {
      submitting = true;
      updateLoginButtonState();

      if (!waitingForCode) {
        loginBtn.textContent = "Envoi du code...";
        await sendLoginVerificationCode({ mail, password, phone, loginRole });

        waitingForCode = true;
        codeField.hidden = false;
        setFieldMessage(codeInput, `Code envoyé à ${mail}.`, "success");
        loginBtn.textContent = "Valider le code";
        codeInput.focus();
        return;
      }

      loginBtn.textContent = "Vérification...";
      const verificationToken = await verifyLoginCode({
        mail,
        code: codeInput.value.trim()
      });

      loginBtn.textContent = "Connexion...";
      const response = await fetch(`${API_URL}/api/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ mail, password, phone, loginRole, verificationToken })
      });
      const data = await response.json();

      if (!response.ok || !data.success || !data.account) {
        throw Object.assign(new Error(data.error || "Connexion impossible."), { code: data.code });
      }

      const connectedProfile =
        data.account ||
        data.profile;

      if (
        data.sessionToken &&
        window.SonaraSession
      ) {
        window.SonaraSession.persist(
          data.sessionToken,
          connectedProfile
        );
      } else {
        localStorage.setItem(
          "sonaraProfile",
          JSON.stringify(connectedProfile)
        );
        localStorage.setItem(
          "sonaraProfileCreated",
          "true"
        );
      }

      // Événement de connexion uniquement après succès réel de /api/login.
      await window.SonaraOrganicAttribution?.trackEvent?.("login", {
        target: "Connexion compte Sonara"
      });

      navigateAfterSuccessfulAuth(connectedProfile);
    } catch (error) {
      if (error.code === "ACCOUNT_BANNED") {
        waitingForCode = false;
        codeField.hidden = true;
        codeInput.value = "";
        loginBtn.textContent = "Envoyer le code de vérification";
        showPermanentBanDialog({ mail, password, appealUntil: error.appealUntil, banReason: error.banReason });
        return;
      }
      console.error("Erreur connexion sécurisée :", error);

      if (waitingForCode) {
        setFieldMessage(codeInput, error.message || "Code incorrect ou expiré.", "error");
        codeField.hidden = false;
        loginBtn.textContent = "Valider le code";
      } else {
        setFieldMessage(mailInput, error.message || "Impossible d'envoyer le code.", "error");
        setFieldMessage(passwordInput, "Vérifiez votre mot de passe.", "error");
        setFieldMessage(phoneInput, "Vérifiez votre numéro de téléphone.", "error");
        loginBtn.textContent = "Envoyer le code de vérification";
      }
    } finally {
      submitting = false;
      updateLoginButtonState();
    }
  });

  updateLoginButtonState();
}

async function recoverStoredInscriptionSession(
  storedProfile = null
) {
  const normalizedStoredProfile =
    storedProfile &&
    typeof storedProfile === "object"
      ? storedProfile
      : null;

  const token =
    window.SonaraSession
      ?.getToken?.() || "";

  if (token) {
    try {
      const response = await fetch(
        `${API_URL}/api/auth/session`,
        {
          method: "GET",
          cache: "no-store",
          headers: {
            Accept: "application/json"
          }
        }
      );

      if (response.ok) {
        const profile =
          await response.json();

        if (
          profile &&
          (profile.accountId || profile.id) &&
          profile.role
        ) {
          window.SonaraSession
            ?.persist?.(
              token,
              profile
            );

          return profile;
        }
      }
    } catch (error) {
      console.warn(
        "Lecture de session impossible :",
        error
      );
    }
  }

  if (
    normalizedStoredProfile &&
    window.SonaraSession?.restore
  ) {
    try {
      const restoredProfile =
        await window.SonaraSession.restore(
          normalizedStoredProfile
        );

      if (
        restoredProfile &&
        (
          restoredProfile.accountId ||
          restoredProfile.id
        ) &&
        restoredProfile.role
      ) {
        return restoredProfile;
      }
    } catch (error) {
      console.warn(
        "Restauration du compte impossible :",
        error
      );
    }
  }

  return null;
}

async function startInscriptionPage() {
  const params =
    new URLSearchParams(
      window.location.search
    );

  const mode =
    String(
      params.get("mode") || ""
    ).toLowerCase();

  if (mode === "password-reset") {
    renderPasswordReset();
    return;
  }

  if (mode === "ban") {
    try {
      const notice = await window.SonaraSession?.checkBanNotice?.();
      if (notice) {
        showPermanentBanDialog({ appealUntil: notice.appealUntil, banReason: notice.banReason, locked: true });
        return;
      }
      window.location.replace("/app/pages/auth/inscription.html");
      return;
    } catch {
      const message = document.createElement("p");
      message.setAttribute("role", "status");
      message.textContent = "Impossible de vérifier la décision. Actualisez la page pour réessayer.";
      document.body.append(message);
      return;
    }
  }

  const sharedPackRedirect =
    normalizeSharedPackRedirect(
      params.get("redirect")
    ) ||
    getRememberedSharedPackRedirect();

  const storedProfileRaw =
    localStorage.getItem(
      "sonaraProfile"
    );

  let storedProfile = null;

  if (storedProfileRaw) {
    try {
      storedProfile =
        JSON.parse(
          storedProfileRaw
        );
    } catch (error) {
      console.warn(
        "Profil local illisible, tentative de récupération de session :",
        error
      );
    }
  }

  /*
    Dans le flux d'un pack partagé, un profil local seul
    ne suffit pas : on vérifie ou restaure d'abord la session.
    Cela évite d'afficher l'inscription à un compte encore valide
    et évite aussi de sauter la connexion avec un profil périmé.
  */
  if (sharedPackRedirect) {
    const recoveredProfile =
      await recoverStoredInscriptionSession(
        storedProfile
      );

    if (recoveredProfile) {
      window.location.replace(
        getAccountRedirect(
          recoveredProfile
        )
      );

      return;
    }

    renderLogin();
    return;
  }

  if (storedProfile) {
    const profileId =
      storedProfile?.accountId ||
      storedProfile?.id;

    if (
      profileId &&
      storedProfile?.role
    ) {
      window.location.replace(
        getAccountRedirect(
          storedProfile
        )
      );

      return;
    }
  }

  const recoveredProfile =
    await recoverStoredInscriptionSession(
      storedProfile
    );

  if (recoveredProfile) {
    window.location.replace(
      getAccountRedirect(
        recoveredProfile
      )
    );

    return;
  }

  if (mode === "login") renderLogin();
  else renderChoicePage();
  showModerationOutcome();
}

function showModerationOutcome() {
  const code = sessionStorage.getItem("sonaraModerationOutcome");
  sessionStorage.removeItem("sonaraModerationOutcome");
  const outcomes = new Map([
    ["BAN_LIFTED", ["Votre bannissement a été levé", "Accès au compte rétabli", "Vous pouvez de nouveau vous connecter à ce compte."]],
    ["ACCOUNT_SUSPENDED", ["Votre compte reste suspendu", "Accès au compte suspendu", "Vous ne pouvez pas vous connecter à ce compte tant que la suspension est en vigueur."]],
    ["ACCOUNT_ACCESS_DENIED", ["L’accès à ce compte n’a pas été rétabli", "Connexion à ce compte non autorisée", "Vous ne pouvez pas vous connecter à ce compte. Cette décision n’autorise pas à contourner une sanction."]],
    ["ACCOUNT_PENDING", ["Votre compte est en attente", "Accès en attente de validation", "Attendez la validation de ce compte avant de vous y connecter."]]
  ]);
  const outcome = outcomes.get(code);
  if (!outcome) return;
  const [heading, result, nextStep] = outcome;
  const notice = document.createElement("aside");
  notice.className = "ban-lifted-notice";
  notice.setAttribute("role", "status");
  const icon = document.createElement("span");
  icon.className = "ban-lifted-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = code === "BAN_LIFTED" ? "\u2713" : "!";
  const copy = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = heading;
  const decision = document.createElement("p");
  decision.textContent = "Décision de la modération : " + result + ".";
  const detail = document.createElement("p");
  detail.textContent = nextStep;
  copy.append(title, decision, detail);
  notice.append(icon, copy);
  document.body.prepend(notice);
  let remaining = 20_000;
  let visibleSince = null;
  let timer;
  function syncTimer() {
    clearTimeout(timer);
    if (visibleSince !== null) remaining -= performance.now() - visibleSince;
    visibleSince = null;
    if (remaining <= 0) {
      notice.remove();
      document.removeEventListener("visibilitychange", syncTimer);
    } else if (!document.hidden) {
      visibleSince = performance.now();
      timer = setTimeout(syncTimer, remaining);
    }
  }
  document.addEventListener("visibilitychange", syncTimer);
  syncTimer();
}

startInscriptionPage();

