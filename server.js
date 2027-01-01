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

async function api(req, res, url) {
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
