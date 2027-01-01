# 8 requêtes MongoDB intéressantes

Les requêtes suivantes utilisent les collections de la base `pokedex`.

## 1. Rechercher un Pokémon par son nom français ou anglais

```javascript
db.pokemon.find({
  $or: [
    { nom: { $regex: "pikachu", $options: "i" } },
    { nom_en: { $regex: "pikachu", $options: "i" } }
  ]
})
```

## 2. Filtrer par type, génération et vitesse minimale

```javascript
db.pokemon.find({
  types: "Feu",
  generation: 1,
  vitesse: { $gte: 100 }
}).sort({ nom: 1 }).limit(30)
```

## 3. Trouver les Pokémon qui connaissent une attaque

```javascript
db.pokemon.find(
  { "attaques.id": 85 },
  { _id: 0, nom: 1, types: 1, "attaques.$": 1 }
)
```

## 4. Afficher les Pokémon les plus rapides

```javascript
db.pokemon.find(
  {},
  { _id: 0, nom: 1, types: 1, vitesse: 1 }
).sort({ vitesse: -1, nom: 1 }).limit(10)
```

## 5. Lister les attaques puissantes d'un type

```javascript
db.attaques.find(
  { type: "Feu", puissance: { $gte: 80 } },
  { _id: 0, nom: 1, type: 1, puissance: 1, precision: 1 }
).sort({ puissance: -1, nom: 1 })
```

## 6. Trouver les types d'attaque super efficaces contre un type

```javascript
db.efficacite.find(
  { defenseur: "Plante", multiplicateur: { $gt: 1 } },
  { _id: 0, attaquant: 1, defenseur: 1, multiplicateur: 1 }
).sort({ multiplicateur: -1 })
```

## 7. Afficher les équipes enregistrées, de la plus récente à la plus ancienne

```javascript
db.equipes.find(
  {},
  { _id: 0, id: 1, nom: 1, notes: 1, pokemonIds: 1, created_at: 1 }
).sort({ created_at: -1 })
```

## 8. Afficher une équipe avec les informations de ses Pokémon

```javascript
db.equipes.aggregate([
  { $match: { id: 1 } },
  {
    $lookup: {
      from: "pokemon",
      localField: "pokemonIds",
      foreignField: "id",
      as: "pokemon"
    }
  },
  {
    $project: {
      _id: 0,
      nom: 1,
      notes: 1,
      pokemonIds: 1,
      "pokemon.nom": 1,
      "pokemon.numero": 1,
      "pokemon.types": 1
    }
  }
])
```
