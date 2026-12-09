// ---------- Accesso ----------
// Solo chi ha fatto l'accesso può usare l'app: senza accesso si va alla pagina di login.
// Supabase salva l'accesso sul telefono (sempre con questa chiave) e lo rinnova da solo.
const CHIAVE_ACCESSO = "sb-ixarnqyrsonhshkctcki-auth-token";
const PAGINA_LOGIN = "page_login.html";

function accessoSalvato() {
    try {
        const s = JSON.parse(localStorage.getItem(CHIAVE_ACCESSO));
        return !!(s && s.refresh_token);
    } catch (e) {
        return false;
    }
}

(function controllaAccesso() {
    const pagina = location.pathname.split("/").pop() || "index.html";
    if (pagina === PAGINA_LOGIN) {
        if (accessoSalvato()) location.replace("index.html");
        return;
    }
    if (!accessoSalvato()) {
        location.replace(PAGINA_LOGIN + "?torna=" + encodeURIComponent(pagina + location.search));
    }
})();

async function esci() {
    if (!confirm("Vuoi uscire dall'app su questo telefono?")) return;
    try {
        const db = supabase.createClient(
            "https://ixarnqyrsonhshkctcki.supabase.co",
            "sb_publishable_pGINBChZ1U3J4xUEvb0XtQ_pR7wc9eZ"
        );
        await db.auth.signOut();
    } catch (e) {}
    try { localStorage.removeItem(CHIAVE_ACCESSO); } catch (e) {}
    location.replace(PAGINA_LOGIN);
}

// Cambia la password di chi ha fatto l'accesso su questo telefono
function cambiaPassword() {
    let modal = document.getElementById("passwordModal");
    if (!modal) {
        modal = document.createElement("div");
        modal.id = "passwordModal";
        modal.className = "modal";
        modal.innerHTML = `
            <form class="modal-content" onsubmit="salvaPassword(event)">
                <h3>Cambia password</h3>
                <div class="field">
                    <label for="pw_nuova">Nuova password</label>
                    <input type="password" id="pw_nuova" autocomplete="new-password" minlength="6" required>
                </div>
                <div class="field">
                    <label for="pw_ripeti">Ripeti la nuova password</label>
                    <input type="password" id="pw_ripeti" autocomplete="new-password" minlength="6" required>
                </div>
                <p class="login-errore" id="pw_errore" aria-live="polite"></p>
                <div class="modal-buttons">
                    <button type="button" class="btn btn-secondary" onclick="document.getElementById('passwordModal').style.display='none'">Annulla</button>
                    <button type="submit" class="btn btn-primary" id="pw_salva">Salva</button>
                </div>
            </form>`;
        document.body.appendChild(modal);
    }
    modal.querySelector("form").reset();
    document.getElementById("pw_errore").textContent = "";
    modal.style.display = "flex";
    document.getElementById("pw_nuova").focus();
}

async function salvaPassword(e) {
    e.preventDefault();
    const nuova = document.getElementById("pw_nuova").value;
    const errore = document.getElementById("pw_errore");
    const btn = document.getElementById("pw_salva");
    errore.textContent = "";
    if (nuova.length < 6) return errore.textContent = "Usa almeno 6 caratteri.";
    if (nuova !== document.getElementById("pw_ripeti").value) return errore.textContent = "Le due password non sono uguali.";

    btn.disabled = true;
    let error;
    try {
        const db = supabase.createClient(
            "https://ixarnqyrsonhshkctcki.supabase.co",
            "sb_publishable_pGINBChZ1U3J4xUEvb0XtQ_pR7wc9eZ"
        );
        ({ error } = await db.auth.updateUser({ password: nuova }));
    } catch (ex) {
        error = ex;
    }
    btn.disabled = false;

    if (error) {
        const msg = String(error.message || error);
        errore.textContent = /different from the old/i.test(msg) ? "È uguale alla password di adesso: scegline una diversa."
            : /weak|short|characters/i.test(msg) ? "Password troppo debole: usane una più lunga."
            : /session/i.test(msg) ? "Accesso scaduto: premi «Esci», rientra e riprova."
            : "Password non cambiata: " + msg;
        return;
    }
    document.getElementById("passwordModal").style.display = "none";
    alert("Password cambiata. Dalla prossima volta usa quella nuova.");
}

// Registra il service worker: l'app si installa sul telefono e si apre anche senza rete
if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("sw_2.js", { updateViaCache: "none" })
            .catch(err => console.warn("Service worker non registrato:", err));
    });

    // Quando arriva una versione nuova dell'app ricarico la pagina una volta
    const avevaController = !!navigator.serviceWorker.controller;
    let ricaricata = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (!avevaController || ricaricata) return;
        ricaricata = true;
        window.location.reload();
    });
}

// Dopo aver caricato o sostituito una foto: scarico subito la versione nuova
// e la metto al posto di quella salvata sul telefono.
// La scarico con db.storage...download(): passa da un indirizzo diverso da quello delle foto,
// così non risponde la copia vecchia salvata sul telefono (né quella della CDN di Supabase).
async function aggiornaFotoSalvata(url, db) {
    if (!url || !("caches" in window)) return;
    const pulito = url.split("?")[0];
    try {
        let blob;
        const percorso = pulito.split("/object/public/Immagini/")[1];
        if (db && percorso) {
            const { data, error } = await db.storage.from("Immagini").download(decodeURIComponent(percorso));
            if (error) throw error;
            blob = data;
        } else {
            const res = await fetch(pulito + "?v=" + Date.now(), { mode: "cors", credentials: "omit", cache: "no-store" });
            if (!res.ok) return;
            blob = await res.blob();
        }
        const headers = new Headers({ "Content-Type": blob.type || "image/png" });
        headers.set("x-salvata-il", String(Date.now()));
        headers.set("last-modified", new Date().toUTCString());
        const cache = await caches.open("gewoodart-foto");
        await cache.put(pulito, new Response(blob, { status: 200, statusText: "OK", headers }));
    } catch (e) {
        console.warn("Foto non aggiornata sul telefono:", e);
    }
}

// Dopo aver eliminato una foto: la tolgo anche dal telefono
async function dimenticaFotoSalvata(url) {
    if (!url || !("caches" in window)) return;
    try {
        const cache = await caches.open("gewoodart-foto");
        await cache.delete(url.split("?")[0]);
    } catch (e) {}
}

// ---------- Foto dei lavori personalizzati ----------
// Stanno nel bucket Immagini, cartella "ordini/<id riga ordine>.jpg".
// Se una riga pagata viene eliminata, la foto passa a "vendite/<id vendita>.jpg".
// Il nome del file basta a ritrovarle: nessuna colonna in più nel database.
const FOTO_LAVORI_BASE = "https://ixarnqyrsonhshkctcki.supabase.co/storage/v1/object/public/Immagini/";

function urlFotoLavoro(cartella, id) {
    return FOTO_LAVORI_BASE + cartella + "/" + id + ".jpg";
}

// Elenco delle foto di una cartella (una richiesta leggera, nessuna immagine scaricata)
async function elencoFotoLavori(db, cartella) {
    const nomi = new Set();
    for (let da = 0; ; da += 1000) {
        const { data, error } = await db.storage.from("Immagini").list(cartella, { limit: 1000, offset: da });
        if (error) { console.warn("Elenco foto non letto:", error); return nomi; }
        for (const f of data) if (f.name.endsWith(".jpg")) nomi.add(f.name.slice(0, -4));
        if (data.length < 1000) return nomi;
    }
}

// Foto del telefono (3-5 MB) → JPEG di circa 1200 pixel (150-300 KB)
function rimpicciolisciFoto(file, lato = 1200, qualita = 0.82) {
    return new Promise((ok, ko) => {
        const img = new Image();
        const src = URL.createObjectURL(file);
        img.onload = () => {
            const scala = Math.min(1, lato / Math.max(img.naturalWidth, img.naturalHeight));
            const canvas = document.createElement("canvas");
            canvas.width = Math.round(img.naturalWidth * scala);
            canvas.height = Math.round(img.naturalHeight * scala);
            canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
            URL.revokeObjectURL(src);
            canvas.toBlob(b => b ? ok(b) : ko(new Error("Foto non leggibile")), "image/jpeg", qualita);
        };
        img.onerror = () => { URL.revokeObjectURL(src); ko(new Error("Formato della foto non supportato")); };
        img.src = src;
    });
}

// Metto la foto appena caricata direttamente nella memoria del telefono: niente download da Supabase
async function salvaFotoSulTelefono(url, blob) {
    if (!("caches" in window)) return;
    try {
        const headers = new Headers({ "Content-Type": blob.type || "image/jpeg" });
        headers.set("x-salvata-il", String(Date.now()));
        headers.set("last-modified", new Date().toUTCString());
        const cache = await caches.open("gewoodart-foto");
        await cache.put(url.split("?")[0], new Response(blob, { status: 200, statusText: "OK", headers }));
    } catch (e) {}
}

async function caricaFotoLavoro(db, cartella, id, file) {
    const blob = await rimpicciolisciFoto(file);
    const percorso = `${cartella}/${id}.jpg`;
    const bucket = db.storage.from("Immagini");
    let { error } = await bucket.upload(percorso, blob, { upsert: true, contentType: "image/jpeg" });
    if (error) {
        // Come per le colorazioni: se la sostituzione non è permessa, tolgo la vecchia e ricarico
        const { data: vecchia } = await bucket.download(percorso);
        await bucket.remove([percorso]);
        ({ error } = await bucket.upload(percorso, blob, { contentType: "image/jpeg" }));
        if (error && vecchia) await bucket.upload(percorso, vecchia, { contentType: "image/jpeg" });
    }
    if (error) throw error;
    const url = urlFotoLavoro(cartella, id);
    await salvaFotoSulTelefono(url, blob);
    return url;
}

async function eliminaFotoLavoro(db, cartella, id) {
    const { error } = await db.storage.from("Immagini").remove([`${cartella}/${id}.jpg`]);
    if (!error) await dimenticaFotoSalvata(urlFotoLavoro(cartella, id));
    return error;
}

// La riga d'ordine sta per sparire: se era pagata, la sua foto passa alla vendita
// (copia fatta dentro Supabase, non consuma download); poi tolgo la foto dell'ordine.
async function passaFotoAllaVendita(db, riga, destinatario) {
    try {
        if (riga.pagato) {
            const { data } = await db
                .from("vendite")
                .select("id")
                .eq("colorazioneid", riga.colorazioneid)
                .eq("destinatario", destinatario)
                .order("data", { ascending: false })
                .limit(1);
            if (data && data.length) {
                await db.storage.from("Immagini").copy(`ordini/${riga.id}.jpg`, `vendite/${data[0].id}.jpg`);
            }
        }
        await eliminaFotoLavoro(db, "ordini", riga.id);
    } catch (e) {
        console.warn("Foto del lavoro non spostata:", e);
    }
}

// Scarica una foto: su iPhone si apre la condivisione («Salva immagine»), altrove parte il download
async function scaricaFotoDa(url, nome) {
    let file;
    try {
        const res = await fetch(url.split("?")[0], { mode: "cors", credentials: "omit" });
        if (!res.ok) throw new Error(res.status);
        const blob = await res.blob();
        file = new File([blob], nome, { type: blob.type || "image/jpeg" });
    } catch (e) {
        alert("Non riesco a scaricare la foto. Controlla la connessione.");
        return;
    }
    const suIPhone = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (suIPhone && navigator.canShare?.({ files: [file] })) {
        try {
            await navigator.share({ files: [file] });
            return;
        } catch (e) {
            if (e.name === "AbortError") return;
        }
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

// Magazzino: ogni vendita toglie un pezzo, ogni vendita annullata lo rimette.
// Come nella vecchia app conto solo i colori che hanno già una riga in magazzino.
async function muoviMagazzino(db, colorazioneid, delta) {
    if (!colorazioneid || !delta) return;
    try {
        const { data } = await db.from("magazzino").select("quantita").eq("id", colorazioneid).maybeSingle();
        if (!data) return;
        await db.from("magazzino").update({ quantita: (data.quantita || 0) + delta }).eq("id", colorazioneid);
    } catch (e) {
        console.warn("Magazzino non aggiornato:", e);
    }
}

// Pezzi finiti: aggiunge (o toglie, con delta negativo) pezzi al magazzino, creando la riga se manca.
// Legge il valore attuale da Supabase, così vale anche se l'altro telefono ha appena cambiato.
async function aggiungiAMagazzino(db, colorazioneid, delta, foto) {
    if (!colorazioneid || !delta) return null;
    const { data, error: e1 } = await db.from("magazzino").select("quantita").eq("id", colorazioneid).maybeSingle();
    if (e1) throw e1;
    const nuova = (data?.quantita ?? 0) + delta;
    const riga = { id: colorazioneid, quantita: nuova };
    if (foto) riga.percorsoimmagine = foto;
    const { error } = await db.from("magazzino").upsert(riga);
    if (error) throw error;
    return nuova;
}

// Legge TUTTE le righe di una tabella: Supabase ne restituisce al massimo 1000 per volta
async function leggiTutto(db, tabella, colonne = "*") {
    const tutte = [];
    for (let da = 0; ; da += 1000) {
        const { data, error } = await db
            .from(tabella)
            .select(colonne)
            .order("id", { ascending: true })
            .range(da, da + 999);
        if (error) throw error;
        tutte.push(...data);
        if (data.length < 1000) return tutte;
    }
}

// Giorni da oggi a una data "AAAA-MM-GG" (negativo = già passata)
function giorniA(dataISO) {
    const oggi = new Date();
    oggi.setHours(0, 0, 0, 0);
    const giorno = new Date(String(dataISO).slice(0, 10) + "T00:00:00");
    return Math.round((giorno - oggi) / 86400000);
}

// Negozi degli acquisti: stessa chiave per "Leroy Merlin", "leroy merlin " ecc.
function chiaveNegozio(nome) {
    return String(nome || "").trim().toLowerCase().replace(/\s+/g, " ");
}

// Nomi dei negozi senza doppioni, i più usati per primi
function negoziOrdinati(acquisti) {
    const conta = new Map();
    for (const a of acquisti) {
        const nome = String(a.negozio || "").trim();
        if (nome) conta.set(nome, (conta.get(nome) || 0) + 1);
    }
    const perChiave = new Map();     // per ogni chiave tengo la scrittura più usata
    for (const [nome, n] of conta) {
        const k = chiaveNegozio(nome);
        if (!perChiave.has(k) || perChiave.get(k).n < n) perChiave.set(k, { nome, n });
    }
    return [...perChiave.values()].sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome, "it")).map(x => x.nome);
}

// ---------- Filtri ricordati ----------
// Le caselle dentro .filters (e le schede .tabs con data-ricorda) restano salvate su questo
// telefono, pagina per pagina. Il pulsante «× Togli filtri» le riporta come all'inizio.
// data-ricorda="filtro" sulle schede = anche loro si azzerano; "vista" = si ricordano soltanto.
// data-no-ricorda su una casella = non toccarla.
document.addEventListener("DOMContentLoaded", () => {
    const box = document.querySelector(".filters");
    const schede = document.querySelector(".tabs[data-ricorda]");
    if (!box && !schede) return;

    const chiave = "filtri:" + (location.pathname.split("/").pop() || "index.html");
    const campi = box ? [...box.querySelectorAll("input, select")].filter(c => c.id && !c.hasAttribute("data-no-ricorda")) : [];
    const iniziali = new Map(campi.map(c => [c, c.value]));
    const schedaIniziale = schede?.querySelector(".tab.active");
    const schedeSonoFiltro = schede?.dataset.ricorda === "filtro";
    const inAttesa = new Map();     // menu le cui voci arrivano dopo da Supabase
    const evento = c => (c.tagName === "SELECT" || c.type === "date") ? "change" : "input";

    let salvati = {};
    try { salvati = JSON.parse(localStorage.getItem(chiave)) || {}; } catch (e) {}

    const pulsante = document.createElement("button");
    pulsante.type = "button";
    pulsante.className = "togli-filtri";
    pulsante.textContent = "× Togli filtri";
    pulsante.hidden = true;
    (box || schede).insertAdjacentElement("afterend", pulsante);

    const valore = c => inAttesa.has(c) ? inAttesa.get(c) : c.value;

    function salva() {
        const dati = {};
        for (const c of campi) dati[c.id] = valore(c);
        const attiva = schede?.querySelector(".tab.active");
        if (attiva) dati._scheda = attiva.dataset.vista;
        try { localStorage.setItem(chiave, JSON.stringify(dati)); } catch (e) {}
        aggiornaPulsante();
    }

    function aggiornaPulsante() {
        const attivi = campi.some(c => valore(c) !== iniziali.get(c)) ||
            (schedeSonoFiltro && schede.querySelector(".tab.active") !== schedaIniziale);
        pulsante.hidden = !attivi;
    }

    // Rimetto i valori salvati
    for (const c of campi) {
        const v = salvati[c.id];
        if (v == null || v === c.value) continue;
        if (c.tagName === "SELECT" && ![...c.options].some(o => o.value === v)) {
            inAttesa.set(c, v);
            const osserva = new MutationObserver(() => {
                if (!inAttesa.has(c)) return osserva.disconnect();
                if (![...c.options].some(o => o.value === v)) return;
                osserva.disconnect();
                inAttesa.delete(c);
                c.value = v;
                c.dispatchEvent(new Event("change", { bubbles: true }));
            });
            osserva.observe(c, { childList: true });
        } else {
            c.value = v;
        }
    }
    if (schede && salvati._scheda) {
        const scheda = schede.querySelector(`.tab[data-vista="${salvati._scheda}"]`);
        if (scheda && !scheda.classList.contains("active")) scheda.click();
    }
    aggiornaPulsante();

    box?.addEventListener("input", salva);
    box?.addEventListener("change", salva);
    schede?.addEventListener("click", () => setTimeout(salva));

    pulsante.addEventListener("click", () => {
        inAttesa.clear();
        for (const c of campi) {
            if (c.value === iniziali.get(c)) continue;
            c.value = iniziali.get(c);
            c.dispatchEvent(new Event(evento(c), { bubbles: true }));
        }
        if (schedeSonoFiltro && schedaIniziale && !schedaIniziale.classList.contains("active")) schedaIniziale.click();
        salva();
    });
});
