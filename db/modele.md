# Modèle de données

## Stockage

L'application utilise MongoDB, configuré par `MONGODB_URI` et
`MONGODB_DATABASE`. Au démarrage, le serveur importe les données des fichiers
JSON du dépôt si la collection `metadata` ne contient pas le marqueur
`{ _id: "seeded" }`.

Le modèle est porté par les documents MongoDB ; il n'y a ni schéma SQL ni
validation MongoDB déclarée. Les identifiants `id` sont des identifiants
fonctionnels issus des données, distincts du champ interne MongoDB `_id`.

## Collections métier

### `pokemon`

Un document représente une entrée du Pokédex. Le serveur importe les champs
suivants :

| Champ | Type / contenu |
| --- | --- |
| `id` | Identifiant fonctionnel numérique, unique. |
| `numero` | Numéro Pokédex. |
| `nom`, `nom_en` | Noms français et anglais. |
| `forme`, `forme_principale` | Forme éventuelle et indicateur de forme principale. |
| `generation`, `categorie` | Génération et catégorie. |
| `taille_m`, `poids_kg` | Taille et poids. |
| `pv`, `attaque`, `defense`, `att_spe`, `def_spe`, `vitesse` | Statistiques individuelles. |
| `total_stats` | Total des statistiques. |
| `legendaire`, `fabuleux` | Indicateurs booléens. |
| `talents` | Tableau des talents, avec leur nom et l'indicateur `cache`. |
| `evolution` | Informations sur la chaîne, les évolutions précédentes/suivantes et les conditions. |
| `types` | Tableau des noms de types. |
| `attaques` | Tableau d'attaques apprises, avec notamment `id`, `nom`, `methode` et `niveau`. |

Le serveur expose les six statistiques individuelles sous la propriété imbriquée
`stats` dans les réponses de l'API, même si elles sont stockées à plat dans
MongoDB.

### `attaques`

Un document représente une attaque issue de `attaques.json`. Les champs incluent
notamment `id`, `nom`, `nom_en`, `type`, `categorie`, `puissance`, `precision`,
`pp`, `priorite` et `generation`. Le champ `id` est unique.

### `types`

Un document représente un type et contient notamment `id`, `nom` et `nom_en`.
Le champ `id` est unique.

### `efficacite`

Chaque document décrit un multiplicateur d'efficacité entre deux types, via les
champs `attaquant`, `defenseur` et `multiplicateur`. L'application consulte cette
collection pour calculer la couverture offensive d'une équipe.

### `equipes`

Un document représente une équipe enregistrée :

| Champ | Type / contenu |
| --- | --- |
| `id` | Identifiant numérique attribué par le compteur des équipes, unique. |
| `nom` | Nom de l'équipe. |
| `notes` | Notes libres, chaîne vide par défaut. |
| `pokemonIds` | Identifiants fonctionnels des Pokémon de l'équipe. |
| `created_at` | Date de création au format ISO, stockée comme chaîne. |

L'API accepte une équipe d'un à six Pokémon et vérifie que les identifiants
existent. Cette limite est contrôlée par le serveur, pas par une validation de
schéma MongoDB.

## Collections techniques

- `compteurs` : document `_id: "equipes"` dont le champ `sequence` est incrémenté
  pour attribuer les identifiants des équipes.
- `metadata` : document `_id: "seeded"` indiquant que l'import initial a été
  effectué, et `_id: "pokemon-details-v1"` indiquant que la migration des talents
  et des évolutions a été appliquée.

## Relations fonctionnelles

MongoDB ne déclare pas de clés étrangères dans cette application ; les liens sont
portés par les valeurs des documents :

| Source | Champ | Cible |
| --- | --- | --- |
| `pokemon` | `types[]` | `types.nom` |
| `pokemon` | `attaques[].id` | `attaques.id` |
| `efficacite` | `attaquant`, `defenseur` | `types.nom` |
| `equipes` | `pokemonIds[]` | `pokemon.id` |

Des index uniques sont créés sur `id` dans `pokemon`, `attaques`, `types` et
`equipes`. Le compteur et le marqueur d'import utilisent leur champ `_id`.

## Source et limites des données importées

Les fichiers `pokemon.json`, `attaques.json` et `types.json` sont les sources de
l'import. Le serveur importe explicitement les champs persistés décrits ci-dessus.
La propriété `attaques_jeu`, présente dans le JSON source, n'est pas enregistrée
dans la collection `pokemon`.

Le fichier `pokedex.sqlite` présent à la racine n'est pas utilisé par le serveur ;
la persistance applicative repose sur MongoDB.
