const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
require("dotenv").config();
const { MongoClient } = require("mongodb");

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, "public");
const MONGO_URI = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017";
const DATABASE_NAME = process.env.MONGODB_DATABASE || "pokedex";
const client = new MongoClient(MONGO_URI);
let db;

async function importData() {
  const metadata = db.collection("metadata");
  if (process.argv.includes("--reset")) {
    await db.dropDatabase();
  } else if (await metadata.findOne({ _id: "seeded" })) {
    if (!await metadata.findOne({ _id: "pokemon-details-v1" })) {
      const pokemonList = JSON.parse(fs.readFileSync(path.join(ROOT, "pokemon.json"), "utf8"));
      const result = await db.collection("pokemon").bulkWrite(pokemonList.map(entry => ({
        updateOne: {
          filter: { id: entry.id },
          update: { $set: { talents: entry.talents, evolution: entry.evolution } }
        }
      })));
      if (result.matchedCount !== pokemonList.length) {
        throw new Error(`Migration Pokémon incomplète : ${result.matchedCount}/${pokemonList.length}`);
      }
      await metadata.insertOne({ _id: "pokemon-details-v1" });
    }
    return;
  }

  await Promise.all(["types", "efficacite", "attaques", "pokemon", "equipes", "compteurs"]
    .map(name => db.collection(name).deleteMany({})));

  const typesData = JSON.parse(fs.readFileSync(path.join(ROOT, "types.json"), "utf8"));
  const attacks = JSON.parse(fs.readFileSync(path.join(ROOT, "attaques.json"), "utf8"));
  const pokemonList = JSON.parse(fs.readFileSync(path.join(ROOT, "pokemon.json"), "utf8"));
  const types = db.collection("types");
  const effectiveness = db.collection("efficacite");
  const moves = db.collection("attaques");
  const pokemon = db.collection("pokemon");

  await Promise.all([
    types.createIndex({ id: 1 }, { unique: true }),
    moves.createIndex({ id: 1 }, { unique: true }),
    pokemon.createIndex({ id: 1 }, { unique: true }),
    db.collection("equipes").createIndex({ id: 1 }, { unique: true })
  ]);
  if (typesData.types.length) await types.insertMany(typesData.types);
  if (typesData.efficacite.length) await effectiveness.insertMany(typesData.efficacite);
  if (attacks.length) await moves.insertMany(attacks);
  if (pokemonList.length) {
    await pokemon.insertMany(pokemonList.map(entry => {
      return {
        id: entry.id,
        numero: entry.numero,
        nom: entry.nom,
        nom_en: entry.nom_en,
        forme: entry.forme,
        forme_principale: Boolean(entry.forme_principale),
        generation: entry.generation,
        categorie: entry.categorie,
        taille_m: entry.taille_m,
        poids_kg: entry.poids_kg,
        ...entry.stats,
        total_stats: entry.total_stats,
        legendaire: Boolean(entry.legendaire),
        fabuleux: Boolean(entry.fabuleux),
        talents: entry.talents,
        evolution: entry.evolution,
        types: entry.types,
        attaques: entry.attaques
      };
    }));
  }
  await metadata.insertMany([
    { _id: "seeded" },
    { _id: "pokemon-details-v1" }
  ]);
}

function sendJson(res, status, payload) {
  const body = payload === null ? "" : JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function serializePokemon(document) {
  if (!document) return null;
  const { _id, ...pokemon } = document;
  return {
    ...pokemon,
    types: pokemon.types || [],
    stats: {
      pv: pokemon.pv,
      attaque: pokemon.attaque,
      defense: pokemon.defense,
      att_spe: pokemon.att_spe,
      def_spe: pokemon.def_spe,
      vitesse: pokemon.vitesse
    }
  };
}

function boundedNumber(value, fallback, maximum) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(0, Math.min(Math.floor(number), maximum));
}

async function getPokemonDetail(id) {
  const pokemon = await db.collection("pokemon").findOne({ id });
  if (!pokemon) return null;

  const moveIds = [...new Set(pokemon.attaques.map(move => move.id))];
  const moves = await db.collection("attaques")
    .find({ id: { $in: moveIds } }, { projection: { _id: 0 } }).toArray();
  const moveById = new Map(moves.map(move => [move.id, move]));
  const result = serializePokemon(pokemon);
  result.attaques = pokemon.attaques
    .map(learnedMove => {
      const move = moveById.get(learnedMove.id);
      return move ? { ...move, methode: learnedMove.methode, niveau: learnedMove.niveau } : null;
    })
    .filter(Boolean)
    .sort((a, b) => {
      if (a.niveau == null && b.niveau != null) return 1;
      if (a.niveau != null && b.niveau == null) return -1;
      return (a.niveau ?? 0) - (b.niveau ?? 0) || a.nom.localeCompare(b.nom);
    });
  return result;
}

async function api(req, res, url) {
  if (req.method === "GET" && url.pathname === "/api/options") {
    const [types, generations, moves] = await Promise.all([
      db.collection("types").find({}, { projection: { nom: 1, _id: 0 } }).sort({ id: 1 }).toArray(),
      db.collection("pokemon").distinct("generation"),
      db.collection("attaques").find({}, { projection: { id: 1, nom: 1, type: 1, _id: 0 } }).sort({ nom: 1 }).toArray()
    ]);
    return sendJson(res, 200, {
      types: types.map(type => type.nom),
      generations: generations.sort((a, b) => a - b),
      moves
    });
  }

  if (req.method === "GET" && url.pathname === "/api/pokemon") {
    const search = (url.searchParams.get("q") || "").trim();
    const type = url.searchParams.get("type");
    const generation = url.searchParams.get("generation");
    const minSpeed = boundedNumber(url.searchParams.get("minSpeed"), 0, Number.MAX_SAFE_INTEGER);
    const move = boundedNumber(url.searchParams.get("move"), 0, Number.MAX_SAFE_INTEGER);
    const limit = boundedNumber(url.searchParams.get("limit"), 30, 100) || 30;
    const offset = boundedNumber(url.searchParams.get("offset"), 0, Number.MAX_SAFE_INTEGER);
    const query = {};

    if (search) {
      const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      query.$or = [
        { nom: { $regex: escapedSearch, $options: "i" } },
        { nom_en: { $regex: escapedSearch, $options: "i" } }
      ];
    }
    if (type) query.types = type;
    if (generation) query.generation = Number(generation);
    if (minSpeed) query.vitesse = { $gte: minSpeed };
    if (move) query["attaques.id"] = move;

    const [items, total] = await Promise.all([
      db.collection("pokemon").find(query).sort({ nom: 1 }).skip(offset).limit(limit).toArray(),
      db.collection("pokemon").countDocuments(query)
    ]);
    return sendJson(res, 200, { items: items.map(serializePokemon), total });
  }

  const detailMatch = url.pathname.match(/^\/api\/pokemon\/(\d+)$/);
  if (req.method === "GET" && detailMatch) {
    const pokemon = await getPokemonDetail(Number(detailMatch[1]));
    if (!pokemon) return sendJson(res, 404, { error: "Pokémon introuvable" });
    return sendJson(res, 200, pokemon);
  }

  if (req.method === "GET" && url.pathname === "/api/ranking") {
    const type = url.searchParams.get("type");
    const allowed = new Set(["total_stats", "pv", "attaque", "defense", "att_spe", "def_spe", "vitesse"]);
    const stat = url.searchParams.get("stat") || "total_stats";
    if (!allowed.has(stat)) return sendJson(res, 400, { error: "Statistique invalide" });
    const limit = boundedNumber(url.searchParams.get("limit"), 20, 100) || 20;
    const query = type ? { types: type } : {};
    const rows = await db.collection("pokemon").find(query)
      .sort({ [stat]: -1, nom: 1 }).limit(limit).toArray();
    return sendJson(res, 200, rows.map(serializePokemon));
  }

  return sendJson(res, 404, { error: "Route introuvable" });
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8"
};

async function start() {
  await client.connect();
  db = client.db(DATABASE_NAME);
  await importData();

  const port = Number(process.env.PORT || 3000);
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

  server.listen(port, () => {
    console.log(`Pokédex avancé disponible sur http://localhost:${port}`);
    console.log(`MongoDB connecté à ${MONGO_URI} (${DATABASE_NAME})`);
  });
}

start().catch(error => {
  console.error("Impossible de démarrer le serveur MongoDB :", error);
  process.exitCode = 1;
});
