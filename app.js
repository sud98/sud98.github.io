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
