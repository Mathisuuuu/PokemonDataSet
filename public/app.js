const state = {
  offset: 0,
  limit: 30,
  allPokemon: [],
  team: [],
  options: null
};

async function api(path, options) {
  const response = await fetch(path, options);
  if (!response.ok && response.status !== 204) {
    const body = await response.json().catch(() => ({}));
    throw new Error(body.error || "Erreur réseau");
  }
  return response.status === 204 ? null : response.json();
}

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function typeBadges(types) {
  return types.map(type => `<span class="type-badge">${escapeHtml(type)}</span>`).join("");
}

function pokemonCard(pokemon) {
  return `<article class="pokemon-card" data-id="${pokemon.id}">
    <div class="card-top"><strong>#${String(pokemon.numero).padStart(4, "0")}</strong><span class="number">${pokemon.forme ? "Forme" : "Espèce"}</span></div>
    <h3 class="card-name">${escapeHtml(pokemon.nom)}</h3>
    <div class="types">${typeBadges(pokemon.types)}</div>
    <div class="card-stats">
      <div class="card-stat">Total<strong>${pokemon.total_stats}</strong></div>
      <div class="card-stat">Vitesse<strong>${pokemon.vitesse}</strong></div>
      <div class="card-stat">Attaque<strong>${pokemon.attaque}</strong></div>
    </div>
  </article>`;
}

async function init() {
  state.options = await api("/api/options");
  fillSelect($("#type-filter"), state.options.types);
  fillSelect($("#generation-filter"), state.options.generations);
  fillSelect($("#ranking-type"), state.options.types);
  fillMoveSelect($("#move-filter"), state.options.moves);

  for (let offset = 0; ; offset += 100) {
    const page = await api(`/api/pokemon?limit=100&offset=${offset}`);
    state.allPokemon.push(...page.items);
    if (state.allPokemon.length >= page.total || page.items.length === 0) break;
  }
  fillPokemonSelect($("#compare-a"), state.allPokemon);
  fillPokemonSelect($("#compare-b"), state.allPokemon);

  await searchPokemon(true);
  await loadRanking();
  await loadTeams();
  renderTeamSlots();
  bindNavigation();
  bindSearch();
  bindRanking();
  bindCompare();
  bindTeam();
  bindModal();
  $("#ranking-list").addEventListener("click", event => {
    const row = event.target.closest(".rank-row");
    if (row) showPokemonDetail(Number(row.dataset.id));
  });
}

function fillSelect(select, values) {
  for (const value of values) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    select.append(option);
  }
}

function fillMoveSelect(select, moves) {
  for (const move of moves) {
    const option = document.createElement("option");
    option.value = move.id;
    option.textContent = `${move.nom} · ${move.type}`;
    select.append(option);
  }
}

function fillPokemonSelect(select, pokemonList) {
  for (const pokemon of pokemonList) {
    const option = document.createElement("option");
    option.value = pokemon.id;
    option.textContent = `${pokemon.nom} (#${pokemon.numero})`;
    select.append(option);
  }
}

function bindNavigation() {
  $$("[data-view]").forEach(button => button.addEventListener("click", () => {
    const view = button.dataset.view;
    $$(".view").forEach(section => section.classList.toggle("active", section.id === view));
    $$(".nav-btn").forEach(nav => nav.classList.toggle("active", nav.dataset.view === view));
  }));
}

function bindSearch() {
  $("#search-form").addEventListener("submit", event => {
    event.preventDefault();
    searchPokemon(true);
  });
  $("#load-more").addEventListener("click", () => searchPokemon(false));
  $("#pokemon-grid").addEventListener("click", event => {
    const card = event.target.closest(".pokemon-card");
    if (card) showPokemonDetail(Number(card.dataset.id));
  });
}

async function searchPokemon(reset) {
  if (reset) state.offset = 0;
  const params = new URLSearchParams({
    q: $("#query").value,
    type: $("#type-filter").value,
    generation: $("#generation-filter").value,
    minSpeed: $("#speed-filter").value,
    move: $("#move-filter").value,
    limit: state.limit,
    offset: state.offset
  });
  const result = await api(`/api/pokemon?${params}`);
  $("#pokemon-grid").innerHTML = reset
    ? result.items.map(pokemonCard).join("")
    : $("#pokemon-grid").innerHTML + result.items.map(pokemonCard).join("");
  $("#result-count").textContent = `${result.total} résultat${result.total > 1 ? "s" : ""}`;
  $("#load-more").classList.toggle("hidden", state.offset + result.items.length >= result.total);
  state.offset += result.items.length;
}

async function showPokemonDetail(id) {
  const pokemon = await api(`/api/pokemon/${id}`);
  const moveItems = pokemon.attaques.map(move =>
    `<div><strong>${escapeHtml(move.nom)}</strong> · ${escapeHtml(move.methode)}${move.niveau ? ` niv. ${move.niveau}` : ""}</div>`
  ).join("");
  $("#modal-content").innerHTML = `
    <p class="eyebrow">#${String(pokemon.numero).padStart(4, "0")}</p>
    <h2>${escapeHtml(pokemon.nom)}</h2>
    <div class="types">${typeBadges(pokemon.types)}</div>
    <div class="detail-grid" style="margin:16px 0">
      <div>Taille<strong>${pokemon.taille_m ?? "—"} m</strong></div>
      <div>Poids<strong>${pokemon.poids_kg ?? "—"} kg</strong></div>
      <div>Total<strong>${pokemon.total_stats}</strong></div>
      <div>PV<strong>${pokemon.pv}</strong></div>
      <div>Attaque<strong>${pokemon.attaque}</strong></div>
      <div>Défense<strong>${pokemon.defense}</strong></div>
      <div>Att. spé.<strong>${pokemon.att_spe}</strong></div>
      <div>Déf. spé.<strong>${pokemon.def_spe}</strong></div>
      <div>Vitesse<strong>${pokemon.vitesse}</strong></div>
    </div>
    <h3>Attaques connues (${pokemon.attaques.length})</h3>
    <div class="move-list">${moveItems || "<p>Aucune attaque enregistrée.</p>"}</div>`;
  $("#modal").classList.remove("hidden");
}

function bindModal() {
  $("#modal-close").addEventListener("click", () => $("#modal").classList.add("hidden"));
  $("#modal").addEventListener("click", event => {
    if (event.target === $("#modal")) $("#modal").classList.add("hidden");
  });
}

function bindRanking() {
  $("#ranking-form").addEventListener("submit", event => {
    event.preventDefault();
    loadRanking();
  });
}

async function loadRanking() {
  const type = $("#ranking-type").value;
  const stat = $("#ranking-stat").value;
  const params = new URLSearchParams({ type, stat, limit: 30 });
  const ranking = await api(`/api/ranking?${params}`);
  const max = Math.max(...ranking.map(pokemon => pokemon[stat]), 1);
  $("#ranking-list").innerHTML = ranking.map((pokemon, index) => `
    <article class="rank-row" data-id="${pokemon.id}">
      <span class="rank">${String(index + 1).padStart(2, "0")}</span>
      <strong>${escapeHtml(pokemon.nom)}</strong>
      <div class="bar-track"><div class="bar" style="width:${pokemon[stat] / max * 100}%"></div></div>
      <span class="rank-value">${pokemon[stat]}</span>
    </article>`).join("");
}

function bindCompare() {
  $("#compare-btn").addEventListener("click", async () => {
    const a = $("#compare-a").value;
    const b = $("#compare-b").value;
    if (!a || !b) return;
    const [first, second, shared] = await Promise.all([
      api(`/api/pokemon/${a}`),
      api(`/api/pokemon/${b}`),
      api(`/api/shared-moves?a=${a}&b=${b}`)
    ]);
    renderComparison(first, second, shared);
  });
}

function statLine(label, value, max = 255) {
  return `<div class="stat-line">
    <span>${label}</span>
    <div class="track"><div class="fill" style="width:${Math.min(value / max * 100, 100)}%"></div></div>
    <strong>${value}</strong>
  </div>`;
}

function renderComparison(first, second, shared) {
  function card(pokemon) {
    return `<article class="compare-card">
      <p class="eyebrow">#${String(pokemon.numero).padStart(4, "0")}</p>
      <h2>${escapeHtml(pokemon.nom)}</h2>
      <div class="types">${typeBadges(pokemon.types)}</div>
      ${statLine("PV", pokemon.pv)}
      ${statLine("Attaque", pokemon.attaque)}
      ${statLine("Défense", pokemon.defense)}
      ${statLine("Att. spéciale", pokemon.att_spe)}
      ${statLine("Déf. spéciale", pokemon.def_spe)}
      ${statLine("Vitesse", pokemon.vitesse)}
    </article>`;
  }
  $("#comparison").innerHTML = `
    ${card(first)}
    ${card(second)}
    <div class="panel shared-moves" style="padding:20px">
      <h2>Attaques communes (${shared.length})</h2>
      <div class="move-list">${shared.map(move =>
        `<div><strong>${escapeHtml(move.nom)}</strong> · ${escapeHtml(move.type)} · ${move.puissance ?? "—"} puissance</div>`
      ).join("") || "Aucune attaque commune."}</div>
    </div>`;
}

function bindTeam() {
  $("#save-team").addEventListener("click", saveTeam);
  $("#team-slots").addEventListener("click", event => {
    const slot = event.target.closest(".team-slot");
    if (slot) chooseTeamPokemon(Number(slot.dataset.slot));
  });
  $("#saved-teams").addEventListener("click", event => {
    const button = event.target.closest(".delete-team");
    if (button) deleteTeam(Number(button.dataset.id));
  });
}

function renderTeamSlots() {
  $("#team-slots").innerHTML = Array.from({ length: 6 }, (_, index) => {
    const pokemon = state.team[index];
    return pokemon
      ? `<button type="button" class="team-slot filled" data-slot="${index}">
          <div><strong>${escapeHtml(pokemon.nom)}</strong><br>${typeBadges(pokemon.types)}</div>
        </button>`
      : `<button type="button" class="team-slot" data-slot="${index}">
          <span>Ajouter un Pokémon</span>
        </button>`;
  }).join("");
  updateCoverage();
}

async function chooseTeamPokemon(slot) {
  const options = state.allPokemon.map(pokemon =>
    `<option value="${pokemon.id}">${escapeHtml(pokemon.nom)} (#${pokemon.numero})</option>`
  ).join("");
  $("#modal-content").innerHTML = `
    <p class="eyebrow">Emplacement ${slot + 1}</p>
    <h2>Choisir un Pokémon</h2>
    <input id="team-pokemon-search" type="search" placeholder="Filtrer par nom" style="margin-bottom:10px">
    <select id="team-pokemon-select" size="12">${options}</select>
    <button id="team-pokemon-add" class="primary" style="margin-top:12px">Ajouter</button>`;
  $("#modal").classList.remove("hidden");

  $("#team-pokemon-search").addEventListener("input", event => {
    const query = event.target.value.toLowerCase();
    $("#team-pokemon-select").innerHTML = state.allPokemon
      .filter(pokemon => pokemon.nom.toLowerCase().includes(query))
      .map(pokemon => `<option value="${pokemon.id}">${escapeHtml(pokemon.nom)} (#${pokemon.numero})</option>`)
      .join("");
  });
  $("#team-pokemon-add").onclick = async () => {
    const id = Number($("#team-pokemon-select").value);
    const pokemon = await api(`/api/pokemon/${id}`);
    state.team[slot] = pokemon;
    $("#modal").classList.add("hidden");
    renderTeamSlots();
  };
}

async function updateCoverage() {
  const ids = state.team.filter(Boolean).map(pokemon => pokemon.id);
  if (!ids.length) {
    $("#coverage").innerHTML = "<p>Ajoutez des Pokémon pour analyser la couverture.</p>";
    return;
  }
  const coverage = await api("/api/coverage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pokemonIds: ids })
  });
  $("#coverage").innerHTML = `
    <p><strong>Types couverts</strong></p>
    <div class="coverage-grid">${coverage.covered.map(type => `<span class="type-badge">${escapeHtml(type)}</span>`).join("")}</div>
    <p style="margin-top:16px"><strong>Types sans attaque super efficace</strong></p>
    <div class="coverage-grid">${coverage.uncovered.map(type =>
      `<span class="type-badge uncovered">${escapeHtml(type)}</span>`
    ).join("") || "<span>Couverture complète</span>"}</div>`;
}

async function saveTeam() {
  const name = $("#team-name").value.trim();
  if (!name || state.team.length === 0) {
    alert("Veuillez saisir un nom et ajouter au moins un Pokémon.");
    return;
  }
  await api("/api/teams", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      nom: name,
      notes: $("#team-notes").value,
      pokemonIds: state.team.filter(Boolean).map(pokemon => pokemon.id)
    })
  });
  $("#team-name").value = "";
  $("#team-notes").value = "";
  await loadTeams();
}

async function loadTeams() {
  const teams = await api("/api/teams");
  $("#saved-teams").innerHTML = teams.map(team => `
    <div class="saved-team">
      <div>
        <strong>${escapeHtml(team.nom)}</strong>
        <small>${team.pokemon.map(pokemon => escapeHtml(pokemon.nom)).join(" · ")}</small>
        ${team.notes ? `<br><small>${escapeHtml(team.notes)}</small>` : ""}
      </div>
      <button class="delete-team" data-id="${team.id}">Supprimer</button>
    </div>`).join("") || "<p>Aucune équipe enregistrée.</p>";
}

async function deleteTeam(id) {
  await api(`/api/teams/${id}`, { method: "DELETE" });
  await loadTeams();
}

init().catch(error => {
  document.body.insertAdjacentHTML("afterbegin", `<div style="background:#fdecec;color:#8a2d2b;padding:12px;text-align:center">${escapeHtml(error.message)}</div>`);
});
