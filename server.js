const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, "public");
const DB_PATH = path.join(ROOT, "pokedex.sqlite");

if (process.argv.includes("--reset") && fs.existsSync(DB_PATH)) fs.unlinkSync(DB_PATH);

const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS types (
    id INTEGER PRIMARY KEY,
    nom TEXT NOT NULL,
    nom_en TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS efficacite (
    attaquant TEXT NOT NULL,
    defenseur TEXT NOT NULL,
    multiplicateur REAL NOT NULL,
    PRIMARY KEY (attaquant, defenseur)
  );
  CREATE TABLE IF NOT EXISTS attaques (
    id INTEGER PRIMARY KEY,
    nom TEXT NOT NULL,
    nom_en TEXT NOT NULL,
    type TEXT NOT NULL,
    categorie TEXT NOT NULL,
    puissance INTEGER,
    precision INTEGER,
    pp INTEGER,
    priorite INTEGER,
    generation INTEGER
  );
  CREATE TABLE IF NOT EXISTS pokemon (
    id INTEGER PRIMARY KEY,
    numero INTEGER NOT NULL,
    nom TEXT NOT NULL,
    nom_en TEXT NOT NULL,
    forme TEXT,
    forme_principale INTEGER NOT NULL,
    generation INTEGER NOT NULL,
    categorie TEXT,
    taille_m REAL,
    poids_kg REAL,
    pv INTEGER,
    attaque INTEGER,
    defense INTEGER,
    att_spe INTEGER,
    def_spe INTEGER,
    vitesse INTEGER,
    total_stats INTEGER,
    legendaire INTEGER,
    fabuleux INTEGER
  );
  CREATE TABLE IF NOT EXISTS pokemon_types (
    pokemon_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    slot INTEGER NOT NULL,
    PRIMARY KEY (pokemon_id, slot),
    FOREIGN KEY (pokemon_id) REFERENCES pokemon(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS pokemon_attaques (
    pokemon_id INTEGER NOT NULL,
    attaque_id INTEGER NOT NULL,
    methode TEXT,
    niveau INTEGER,
    PRIMARY KEY (pokemon_id, attaque_id, methode),
    FOREIGN KEY (pokemon_id) REFERENCES pokemon(id) ON DELETE CASCADE,
    FOREIGN KEY (attaque_id) REFERENCES attaques(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS equipes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nom TEXT NOT NULL,
    notes TEXT DEFAULT '',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS equipe_pokemon (
    equipe_id INTEGER NOT NULL,
    pokemon_id INTEGER NOT NULL,
    slot INTEGER NOT NULL,
    PRIMARY KEY (equipe_id, slot),
    FOREIGN KEY (equipe_id) REFERENCES equipes(id) ON DELETE CASCADE,
    FOREIGN KEY (pokemon_id) REFERENCES pokemon(id)
  );
`);

function importData() {
  const count = db.prepare("SELECT COUNT(*) AS n FROM pokemon").get().n;
  if (count > 0 && !process.argv.includes("--reset")) return;

  db.exec("BEGIN");
  db.exec(`DELETE FROM equipe_pokemon;
    DELETE FROM equipes;
    DELETE FROM pokemon_attaques;
    DELETE FROM pokemon_types;
    DELETE FROM pokemon;
    DELETE FROM attaques;
    DELETE FROM efficacite;
    DELETE FROM types;`);

  const typesData = JSON.parse(fs.readFileSync(path.join(ROOT, "types.json"), "utf8"));
  const insertType = db.prepare("INSERT INTO types(id, nom, nom_en) VALUES (?, ?, ?)");
  for (const type of typesData.types) insertType.run(type.id, type.nom, type.nom_en);

  const insertEfficiency = db.prepare("INSERT INTO efficacite(attaquant, defenseur, multiplicateur) VALUES (?, ?, ?)");
  for (const effect of typesData.efficacite) {
    insertEfficiency.run(effect.attaquant, effect.defenseur, effect.multiplicateur);
  }

  const attacks = JSON.parse(fs.readFileSync(path.join(ROOT, "attaques.json"), "utf8"));
  const insertAttack = db.prepare(`INSERT INTO attaques
    (id, nom, nom_en, type, categorie, puissance, precision, pp, priorite, generation)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const attack of attacks) {
    insertAttack.run(attack.id, attack.nom, attack.nom_en, attack.type, attack.categorie,
      attack.puissance, attack.precision, attack.pp, attack.priorite, attack.generation);
  }

  const pokemonList = JSON.parse(fs.readFileSync(path.join(ROOT, "pokemon.json"), "utf8"));
  const insertPokemon = db.prepare(`INSERT INTO pokemon
    (id, numero, nom, nom_en, forme, forme_principale, generation, categorie, taille_m, poids_kg,
     pv, attaque, defense, att_spe, def_spe, vitesse, total_stats, legendaire, fabuleux)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insertPokemonType = db.prepare("INSERT INTO pokemon_types(pokemon_id, type, slot) VALUES (?, ?, ?)");
  const insertPokemonMove = db.prepare(`INSERT OR IGNORE INTO pokemon_attaques
    (pokemon_id, attaque_id, methode, niveau) VALUES (?, ?, ?, ?)`);

  for (const pokemon of pokemonList) {
    insertPokemon.run(pokemon.id, pokemon.numero, pokemon.nom, pokemon.nom_en, pokemon.forme,
      pokemon.forme_principale ? 1 : 0, pokemon.generation, pokemon.categorie,
      pokemon.taille_m, pokemon.poids_kg, pokemon.stats.pv, pokemon.stats.attaque,
      pokemon.stats.defense, pokemon.stats.att_spe, pokemon.stats.def_spe, pokemon.stats.vitesse,
      pokemon.total_stats, pokemon.legendaire ? 1 : 0, pokemon.fabuleux ? 1 : 0);
    pokemon.types.forEach((type, index) => insertPokemonType.run(pokemon.id, type, index + 1));
    for (const move of pokemon.attaques) {
      insertPokemonMove.run(pokemon.id, move.id, move.methode, move.niveau);
    }
  }
  db.exec("COMMIT");
}

importData();

function sendJson(res, status, payload) {
  const body = payload === null ? "" : JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 1_000_000) req.destroy();
    });
    req.on("end", () => {
      try { resolve(body ? JSON.parse(body) : {}); }
      catch { reject(new Error("JSON invalide")); }
    });
  });
}

function pokemonSelect(extraWhere = "") {
  return `SELECT p.*, group_concat(pt.type, '|') AS types
    FROM pokemon p
    LEFT JOIN pokemon_types pt ON pt.pokemon_id = p.id
    ${extraWhere}
    GROUP BY p.id`;
}

function serializePokemon(row) {
  if (!row) return null;
  return {
    ...row,
    forme_principale: Boolean(row.forme_principale),
    legendaire: Boolean(row.legendaire),
    fabuleux: Boolean(row.fabuleux),
    types: row.types ? row.types.split("|") : [],
    stats: {
      pv: row.pv,
      attaque: row.attaque,
      defense: row.defense,
      att_spe: row.att_spe,
      def_spe: row.def_spe,
      vitesse: row.vitesse
    }
  };
}

function getCoverage(pokemonIds) {
  const types = db.prepare("SELECT nom FROM types ORDER BY id").all().map(row => row.nom);
  if (!pokemonIds.length) return { covered: [], uncovered: types };

  const placeholders = pokemonIds.map(() => "?").join(",");
  const effectiveness = new Map(
    db.prepare("SELECT attaquant, defenseur, multiplicateur FROM efficacite").all()
      .map(row => [`${row.attaquant}|${row.defenseur}`, row.multiplicateur])
  );
  const moves = db.prepare(`SELECT DISTINCT pm.pokemon_id, a.type
    FROM pokemon_attaques pm
    JOIN attaques a ON a.id = pm.attaque_id
    WHERE pm.pokemon_id IN (${placeholders})`).all(...pokemonIds);
  const covered = [];

  for (const defender of types) {
    let hasSuperEffectiveMove = false;
    for (const move of moves) {
      const multiplier = effectiveness.get(`${move.type}|${defender}`) || 1;
      if (multiplier > 1) {
        hasSuperEffectiveMove = true;
        break;
      }
    }
    if (hasSuperEffectiveMove) covered.push(defender);
  }

  return { covered, uncovered: types.filter(type => !covered.includes(type)) };
}

async function api(req, res, url) {
  if (req.method === "GET" && url.pathname === "/api/options") {
    return sendJson(res, 200, {
      types: db.prepare("SELECT nom FROM types ORDER BY id").all().map(row => row.nom),
      generations: db.prepare("SELECT DISTINCT generation FROM pokemon ORDER BY generation").all().map(row => row.generation),
      moves: db.prepare("SELECT id, nom, type FROM attaques ORDER BY nom").all()
    });
  }

  if (req.method === "GET" && url.pathname === "/api/pokemon") {
    const search = (url.searchParams.get("q") || "").trim();
    const type = url.searchParams.get("type");
    const generation = url.searchParams.get("generation");
    const minSpeed = Number(url.searchParams.get("minSpeed") || 0);
    const move = url.searchParams.get("move");
    const limit = Math.min(Number(url.searchParams.get("limit") || 30), 100);
    const offset = Number(url.searchParams.get("offset") || 0);
    const conditions = ["1=1"];
    const params = [];

    if (search) {
      conditions.push("(p.nom LIKE ? OR p.nom_en LIKE ?)");
      params.push(`%${search}%`, `%${search}%`);
    }
    if (type) {
      conditions.push("p.id IN (SELECT pokemon_id FROM pokemon_types WHERE type = ?)");
      params.push(type);
    }
    if (generation) {
      conditions.push("p.generation = ?");
      params.push(Number(generation));
    }
    if (minSpeed) {
      conditions.push("p.vitesse >= ?");
      params.push(minSpeed);
    }
    if (move) {
      conditions.push("p.id IN (SELECT pokemon_id FROM pokemon_attaques WHERE attaque_id = ?)");
      params.push(Number(move));
    }

    const where = `WHERE ${conditions.join(" AND ")}`;
    const rows = db.prepare(`${pokemonSelect(where)} ORDER BY p.nom LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);
    const count = db.prepare(`SELECT COUNT(*) AS n FROM pokemon p ${where}`)
      .get(...params).n;
    return sendJson(res, 200, { items: rows.map(serializePokemon), total: count });
  }

  const detailMatch = url.pathname.match(/^\/api\/pokemon\/(\d+)$/);
  if (req.method === "GET" && detailMatch) {
    const id = Number(detailMatch[1]);
    const row = db.prepare(pokemonSelect("WHERE p.id = ?")).get(id);
    if (!row) return sendJson(res, 404, { error: "Pokémon introuvable" });
    const pokemon = serializePokemon(row);
    pokemon.attaques = db.prepare(`SELECT a.*, pm.methode, pm.niveau
      FROM pokemon_attaques pm JOIN attaques a ON a.id = pm.attaque_id
      WHERE pm.pokemon_id = ?
      ORDER BY pm.niveau IS NULL, pm.niveau, a.nom`).all(id);
    return sendJson(res, 200, pokemon);
  }

  if (req.method === "GET" && url.pathname === "/api/ranking") {
    const type = url.searchParams.get("type");
    const allowed = new Set(["total_stats", "pv", "attaque", "defense", "att_spe", "def_spe", "vitesse"]);
    const stat = url.searchParams.get("stat") || "total_stats";
    if (!allowed.has(stat)) return sendJson(res, 400, { error: "Statistique invalide" });
    const limit = Math.min(Number(url.searchParams.get("limit") || 20), 100);
    const params = [];
    let join = "";
    let where = "";
    if (type) {
      join = "JOIN pokemon_types pt ON pt.pokemon_id = p.id";
      where = "WHERE pt.type = ?";
      params.push(type);
    }
    const rows = db.prepare(`SELECT p.*,
      (SELECT group_concat(pt.type, '|') FROM pokemon_types pt WHERE pt.pokemon_id = p.id) AS types
      FROM pokemon p ${join} ${where}
      ORDER BY p.${stat} DESC, p.nom LIMIT ?`).all(...params, limit);
    return sendJson(res, 200, rows.map(serializePokemon));
  }

  if (req.method === "GET" && url.pathname === "/api/shared-moves") {
    const a = Number(url.searchParams.get("a"));
    const b = Number(url.searchParams.get("b"));
    if (!a || !b) return sendJson(res, 400, { error: "Deux Pokémon sont requis" });
    const rows = db.prepare(`SELECT DISTINCT a.*
      FROM pokemon_attaques pa1
      JOIN pokemon_attaques pa2 ON pa2.attaque_id = pa1.attaque_id
      JOIN attaques a ON a.id = pa1.attaque_id
      WHERE pa1.pokemon_id = ? AND pa2.pokemon_id = ?
      ORDER BY a.nom`).all(a, b);
    return sendJson(res, 200, rows);
  }

  if (req.method === "POST" && url.pathname === "/api/coverage") {
    const data = await readJson(req);
    const ids = Array.isArray(data.pokemonIds)
      ? data.pokemonIds.map(Number).filter(Boolean).slice(0, 6)
      : [];
    return sendJson(res, 200, getCoverage(ids));
  }

  if (req.method === "GET" && url.pathname === "/api/teams") {
    const teams = db.prepare("SELECT * FROM equipes ORDER BY created_at DESC").all();
    const result = teams.map(team => ({
      ...team,
      pokemon: db.prepare(`SELECT p.*, ep.slot,
          (SELECT group_concat(pt.type, '|') FROM pokemon_types pt WHERE pt.pokemon_id = p.id) AS types
        FROM equipe_pokemon ep JOIN pokemon p ON p.id = ep.pokemon_id
        WHERE ep.equipe_id = ? ORDER BY ep.slot`).all(team.id).map(serializePokemon)
    }));
    return sendJson(res, 200, result);
  }

  if (req.method === "POST" && url.pathname === "/api/teams") {
    const data = await readJson(req);
    if (!data.nom || !Array.isArray(data.pokemonIds) ||
        data.pokemonIds.length === 0 || data.pokemonIds.length > 6) {
      return sendJson(res, 400, { error: "Nom requis et équipe limitée à 6 Pokémon" });
    }
    db.exec("BEGIN");
    const info = db.prepare("INSERT INTO equipes(nom, notes) VALUES (?, ?)").run(data.nom.trim(), data.notes || "");
    const teamId = Number(info.lastInsertRowid);
    const insert = db.prepare("INSERT INTO equipe_pokemon(equipe_id, pokemon_id, slot) VALUES (?, ?, ?)");
    data.pokemonIds.forEach((id, index) => insert.run(teamId, Number(id), index + 1));
    db.exec("COMMIT");
    return sendJson(res, 201, { id: teamId });
  }

  const teamMatch = url.pathname.match(/^\/api\/teams\/(\d+)$/);
  if (req.method === "DELETE" && teamMatch) {
    db.prepare("DELETE FROM equipes WHERE id = ?").run(Number(teamMatch[1]));
    return sendJson(res, 204, null);
  }

  return sendJson(res, 404, { error: "Route introuvable" });
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8"
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (url.pathname.startsWith("/api/")) return await api(req, res, url);

    let file = path.join(PUBLIC, url.pathname === "/" ? "index.html" : url.pathname.slice(1));
    if (!file.startsWith(PUBLIC)) return sendJson(res, 403, { error: "Accès refusé" });
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      file = path.join(PUBLIC, "index.html");
    }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  } catch (error) {
    console.error(error);
    sendJson(res, 500, { error: error.message });
  }
});

const PORT = Number(process.env.PORT || 3000);
server.listen(PORT, () => {
  console.log(`Pokédex avancé disponible sur http://localhost:${PORT}`);
  if (process.argv.includes("--reset")) console.log("Base SQLite réimportée.");
});
