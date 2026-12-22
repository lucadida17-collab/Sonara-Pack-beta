async function waitForPageSession() {
  const sessionReady =
    window.sonaraPageSessionReady;

  if (!sessionReady) {
    return true;
  }

  try {
    return Boolean(
      await sessionReady
    );
  } catch (error) {
    console.error(
      "Header : session de page indisponible.",
      error
    );

    return false;
  }
}

async function loadDynamicHeader() {
  const sessionIsReady =
    await waitForPageSession();

  if (!sessionIsReady) {
    return;
  }

  const container = document.querySelector(".header");

  if (!container) {
    console.error("Header : conteneur .header introuvable.");
    return;
  }

  try {
    const response = await fetch("/app/pages/components/header/header.html", {
      cache: "no-store"
    });

    if (!response.ok) {
      throw new Error(
        `Impossible de charger le header : ${response.status}`
      );
    }

    container.innerHTML = await response.text();

    initDynamicHeader();
    installSonaraLocalRefresh();
  } catch (error) {
    console.error("Erreur header :", error);
  }
}

function initDynamicHeader() {
  const profile = getStoredProfile();

  const profileButton =
    document.getElementById("dynamicHeaderProfile");

  const profileImage =
    document.getElementById("dynamicHeaderImage");

  const profileIcon =
    document.getElementById("dynamicHeaderIcon");

  const pageTitle =
    document.getElementById("dynamicHeaderTitle");

  const shareButton =
    document.getElementById("dynamicHeaderShare");

  if (
    !profileButton ||
    !profileImage ||
    !profileIcon ||
    !pageTitle
  ) {
    console.error("Header : éléments internes introuvables.");
    return;
  }

  pageTitle.textContent = getCurrentPageTitle();

  const storedImage = getProfileImageByRole(profile);
  const imageUrl = buildProfileImageUrl(storedImage);

  function showDefaultIcon() {
    profileImage.onerror = null;
    profileImage.removeAttribute("src");
    profileImage.hidden = true;
    profileIcon.hidden = false;

    if (window.lucide) {
      lucide.createIcons();
    }
  }

  if (imageUrl) {
    profileImage.src = imageUrl;
    profileImage.hidden = false;
    profileIcon.hidden = true;

    profileImage.onerror = showDefaultIcon;
  } else {
    showDefaultIcon();
  }

  profileButton.addEventListener(
    "click",
    redirectToProfilePage
  );

  if (shareButton) {
    window.SonaraShareIcon?.apply(shareButton);
    shareButton.addEventListener("click", shareSonaraPlatform);
  }

  if (window.lucide) {
    lucide.createIcons();
  }
  setupArtistInbox();
}


async function shareSonaraPlatform() {
  const url = new URL("/", window.location.origin).href;
  const shareData = {
    title: "Sonara Pack",
    text: "Sonara Pack",
    url
  };

  if (typeof navigator.share === "function") {
    try {
      await navigator.share(shareData);
      return;
    } catch (error) {
      if (error?.name === "AbortError") return;
      console.warn("Header : partage natif indisponible, copie du lien utilisée.", error);
    }
  }

  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(url);
      return;
    }

    const textarea = document.createElement("textarea");
    textarea.value = url;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    textarea.style.left = "-9999px";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
  } catch (error) {
    console.warn("Header : copie du lien Sonara Pack impossible.", error);
  }
}

function getProfilePageUrl() {
  return new URL(
    "/app/pages/account/profile.html",
    window.location.origin
  );
}

function redirectToProfilePage() {
  const profileUrl =
    getProfilePageUrl();

  window.location.assign(
    profileUrl.href
  );
}

function getStoredProfile() {
  try {
    return JSON.parse(
      localStorage.getItem("sonaraProfile") || "null"
    );
  } catch (error) {
    console.error("Profil local invalide :", error);
    return null;
  }
}

function getProfileImageByRole(profile) {
  if (!profile) return "";


  if (
    profile.role === "artist" ||
    profile.role === "both"   ||
    profile.role === "user"   
  ) {
    return profile.imageProfile || "";
  }

  return "";
}

function buildProfileImageUrl(imageValue) {
  if (!imageValue) return "";

  const value = String(imageValue).trim();

  if (
    value.startsWith("http://") ||
    value.startsWith("https://") ||
    value.startsWith("data:") ||
    value.startsWith("blob:")
  ) {
    return value;
  }

  if (value.startsWith("/")) {
    return `${API_URL}${value}`;
  }

  return `${API_URL}/uploads/${value}`;
}

function getCurrentPageTitle() {
  const pageName = window.location.pathname
    .split("/")
    .pop()
    .replace(".html", "")
    .toLowerCase();

  if (pageName === "home" && new URLSearchParams(location.search).get("vue") === "explorer" &&
      /^(localhost|127\.0\.0\.1|192\.168\.|10\.)/.test(location.hostname)) {
    return "Explorer · Version bêta";
  }

  if (pageName === "dashboard") {
    const mode = new URLSearchParams(window.location.search).get("mode");
    return mode === "management"
      ? "Management artiste"
      : "Artist Dashboard";
  }

  const pageTitles = {
    home: "Accueil",
    library: "Bibliothèque",
    pack: "Pack",
    montage: "Sonara Sync",
    "sync-saves": "Sauvegardes Sonara Sync",
  };

  return pageTitles[pageName] || "Sonara Pack";
}

document.addEventListener(
  "DOMContentLoaded",
  loadDynamicHeader
);
// V1 LOCAL: personal in-app notifications and followed artists.
async function setupArtistInbox() {
  const state=await window.SonaraCommercial?.ready?.();
  if(state?.environment!=="local" || state.mode!=="COMMERCIAL") return;
  const actions=document.querySelector(".dynamic-header-actions");
  if(!actions || actions.querySelector("[data-sonara-inbox]")) return;
  const button=document.createElement("button");
  button.type="button";button.className="dynamic-header-share sonara-inbox-button";
  button.dataset.sonaraInbox="";button.setAttribute("aria-label","Notifications");button.setAttribute("aria-haspopup","dialog");
  button.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg><span class="sonara-inbox-count" hidden></span>';
  actions.prepend(button);
  const count=button.querySelector("span");
  const dialog=document.createElement("dialog");dialog.className="sonara-inbox-dialog";
  dialog.setAttribute("aria-labelledby","sonaraInboxTitle");
  dialog.innerHTML='<div class="sonara-inbox-heading"><h2 id="sonaraInboxTitle">Notifications</h2><button type="button" data-close aria-label="Fermer">×</button></div><div class="sonara-inbox-tabs"><button type="button" data-tab="notifications" aria-pressed="true">Notifications</button><button type="button" data-tab="subscriptions" aria-pressed="false">Abonnements</button></div><button type="button" data-read>Tout marquer comme lu</button><div class="sonara-inbox-list" aria-live="polite"></div>';
  document.body.append(dialog);
  const list=dialog.querySelector(".sonara-inbox-list"), read=dialog.querySelector("[data-read]");
  let data=null,tab="notifications",busy=false;
  const endpoint=`${API_URL}/api/account/artist-inbox`;
  const message=text=>{const p=document.createElement("p");p.textContent=text;list.replaceChildren(p);window.SonaraI18n?.refresh?.();};
  function render() {
    count.hidden=!(data?.unread>0);count.textContent=data?.unread>99?"99+":String(data?.unread||0);
    if(!dialog.open)return;
    read.hidden=tab!=="notifications"||!data?.unread;
    list.replaceChildren();
    if(!data) {message("Chargement…");return;}
    const items=data[tab]||[];
    if(!items.length){message(tab==="notifications"?"Aucune notification":"Aucun abonnement");return;}
    for(const item of items) {
      const link=document.createElement("a");link.className="sonara-inbox-item";
      const title=document.createElement("strong"), detail=document.createElement("span");
      title.dataset.userContent="";title.textContent=tab==="notifications"?item.artistName:item.name;
      if(tab==="notifications") {
        link.href=`/app/pages/catalog/pack.html?id=${encodeURIComponent(item.packId)}${item.trackId?`&trackId=${encodeURIComponent(item.trackId)}`:""}`;
        link.classList.toggle("is-unread",!item.read);
        const label=document.createElement("span");label.textContent="Nouvelle publication";
        const work=document.createElement("span");work.dataset.userContent="";work.textContent=item.title;
        detail.append(label,document.createTextNode(" · "),work);
      } else {
        link.href=`/app/pages/catalog/artist.html?id=${encodeURIComponent(item.artistId)}`;
        detail.textContent=item.notificationsEnabled?"Notifications activées":"Notifications désactivées";
      }
      link.append(title,detail);list.append(link);
    }
    window.SonaraI18n?.refresh?.();
  }
  async function refresh(mark=false) {
    if(busy||document.hidden)return;
    busy=true;read.disabled=true;
    try {
      const response=await fetch(endpoint,mark?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({readThrough:data?.latest||0})}:{cache:"no-store"});
      if(!response.ok)throw Error("Inbox unavailable");
      data=await response.json();render();
    }catch(_){if(dialog.open)message("Notifications indisponibles");}
    finally{busy=false;read.disabled=false;}
  }
  button.addEventListener("click",()=>{dialog.showModal();render();refresh();});
  dialog.querySelector("[data-close]").addEventListener("click",()=>dialog.close());
  dialog.querySelectorAll("[data-tab]").forEach(control=>control.addEventListener("click",()=>{
    tab=control.dataset.tab;dialog.querySelectorAll("[data-tab]").forEach(c=>c.setAttribute("aria-pressed",String(c===control)));render();
  }));
  read.addEventListener("click",()=>refresh(true));
  window.addEventListener("sonara:artist-follow-changed",()=>refresh());
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)refresh();});
  let timer=setInterval(()=>refresh(),60000);
  window.addEventListener("pagehide",()=>clearInterval(timer));
  window.addEventListener("pageshow",event=>{if(event.persisted){clearInterval(timer);timer=setInterval(()=>refresh(),60000);refresh();}});
  await refresh();
  window.SonaraI18n?.refresh?.();
}

function installSonaraLocalRefresh() {
  if (typeof SONARA_ENV === 'undefined' || SONARA_ENV !== 'local' ||
      window !== window.top || document.querySelector('.library-content')) return;
  const setup = () => {
    if (!window.sonaraMountLibraryContinuity || document.querySelector('.sonara-refresh-bar')) return;
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = '/app/css/catalog/library-continuity.css?v=14';
    document.head.append(style);
    window.sonaraMountLibraryContinuity({standalone:true});
  };
  if (window.sonaraMountLibraryContinuity) { setup(); return; }
  const script = document.createElement('script');
  script.src = '/app/js/components/navigation/library-continuity.js?v=update-v1-phase';
  script.addEventListener('load',setup,{once:true});
  document.head.append(script);
}
