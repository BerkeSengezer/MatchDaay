"use strict";

const byId = (id) => document.getElementById(id);
const positions = {
  GK: "Kaleci",
  DEF: "Defans",
  MID: "Orta saha",
  FWD: "Forvet",
};
const formation = [["GK"], ["DEF", "DEF"], ["MID", "MID", "MID"], ["FWD"]];
const positionBySlot = formation.flat();
const scoreCategories = [
  ["effort", "Efor (Effort)"],
  ["attacking", "Hücum katkısı (Attacking contribution)"],
  ["defensive", "Savunma katkısı (Defensive contribution)"],
  ["passing", "Pas (Passing)"],
  ["shooting", "Şut (Shooting)"],
];
const tagLabels = {
  playmaker: "Oyun kurucu (Playmaker)",
  shares_ball: "Topu paylaşır (Shares the Ball)",
  competitive: "Rekabetçi (Competitive)",
  presses: "Baskı yapar (Presses)",
  team_player: "Takım oyuncusu (Team Player)",
  holds_ball: "Topu fazla tutar (Holds the Ball Too Long)",
};
const money = new Intl.NumberFormat("tr-TR", {
  style: "currency",
  currency: "TRY",
});
const dateFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "long" });
let user;
let routeVersion = 0;

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function showMessage(text, error = false, dialog) {
  const message = dialog?.open
    ? dialog.querySelector("[data-message]")
    : byId("message");
  message.textContent = text;
  message.className = error ? "error" : "";
  message.hidden = !text;
}

async function perform(control, run, dialog) {
  control.disabled = true;
  showMessage("", false, dialog);
  try {
    await run();
  } catch (error) {
    showMessage(error.message, true, dialog);
  } finally {
    control.disabled = false;
  }
}

function button(text, run, className) {
  const node = el("button", text, className);
  node.type = "button";
  node.addEventListener("click", () => perform(node, run));
  return node;
}

async function api(path, method = "GET", data = {}) {
  const options =
    method === "GET"
      ? {}
      : {
          method,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        };
  const response = await fetch("/api" + path, options);
  const result = await response.json();
  if (!response.ok) {
    throw Object.assign(new Error(result.error || "İşlem tamamlanamadı."), {
      status: response.status,
    });
  }
  return result;
}

function bindForm(id, handler) {
  const form = byId(id);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const control =
      event.submitter || form.querySelector('button:not([type="button"])');
    const data = Object.fromEntries(new FormData(form));
    void perform(control, () => handler(data, form), form.closest("dialog"));
  });
}

function showSection(id) {
  for (const section of ["access", "dashboard", "profile-page", "details"]) {
    byId(section).hidden = section !== id;
  }
  byId("nav").hidden = !user;
  byId("nav-matches").setAttribute(
    "aria-current",
    id === "dashboard" ? "page" : "false",
  );
  byId("nav-profile").setAttribute(
    "aria-current",
    id === "profile-page" ? "page" : "false",
  );
}

function matchDate(match) {
  return (
    dateFormat.format(new Date(match.date + "T12:00:00")) + " · " + match.time
  );
}

function syncProfile() {
  const profile = byId("profile").elements;
  profile.namedItem("primaryPosition").value = user.primaryPosition;
  profile.namedItem("secondaryPosition").value = user.secondaryPosition || "";
  byId("profile-name").textContent = user.name;
  const prefs = [user.primaryPosition, user.secondaryPosition]
    .filter(Boolean)
    .map((pos) => positions[pos])
    .join(" / ");
  byId("profile-meta").textContent = user.email + " · Mevcut tercih: " + prefs;
}

function renderList(matches) {
  const activeMatches = matches.filter((match) => !match.completedAt);
  const completedCount = matches.filter((match) => match.completedAt).length;

  const list = byId("list");
  list.replaceChildren();
  if (!activeMatches.length) list.append(el("li", "Aktif maçın yok."));
  const statuses = { confirmed: "Onaylı", waiting: "Bekleme listesinde" };
  for (const match of activeMatches) {
    const item = el("li");
    const link = el("a");
    link.href = "#match/" + match.id;
    const status = match.cancelledAt
      ? "İptal edildi"
      : statuses[match.status] || "Organizatör";
    link.append(
      el("strong", match.venue),
      el("small", matchDate(match) + " · " + status),
    );
    item.append(link);
    list.append(item);
  }

  byId("completed-summary").textContent = completedCount
    ? `Tamamlanmış ${completedCount} maçın, kayıtlı dizilişlerin ve pozisyon istatistiklerin profilinde yer alıyor.`
    : "Henüz tamamlanmış maçın yok. Tercihlerini ve maç geçmişini profilinden yönetebilirsin.";
}

function renderProfile(history) {
  syncProfile();

  const historyList = byId("history-list");
  historyList.replaceChildren();
  if (!history.matches.length) {
    historyList.append(el("li", "Henüz tamamlanmış maçın yok."));
  } else {
    for (const match of history.matches) {
      const item = el("li");
      const link = el("a");
      link.href = "#match/" + match.id;
      const role = match.position
        ? `Takım ${match.team} · ${positions[match.position]}`
        : "Organizatör (Sahada oynamadı)";
      const info = el("div");
      info.append(
        el("strong", match.venue),
        el("br"),
        el("small", matchDate(match) + " · " + role),
      );
      link.append(info, el("small", "Sonuçlar →"));
      item.append(link);
      historyList.append(item);
    }
  }

  const statsGrid = byId("position-stats");
  statsGrid.replaceChildren();
  if (!history.positionStats.length) {
    statsGrid.append(
      el("p", "Henüz tamamlanmış bir maçta oynamadın.", "muted"),
    );
    return;
  }

  for (const stat of history.positionStats) {
    const card = el("article", undefined, "result-card");
    const head = el("div", undefined, "result-head");
    head.append(
      el("strong", positions[stat.position] + " (" + stat.position + ")"),
      el("span", stat.appearances + " maç", "tag-badge"),
    );
    card.append(
      head,
      renderAverageList(stat.averages),
      renderTagBadges(stat.tags),
    );
    statsGrid.append(card);
  }
}

async function renderRoute() {
  const request = ++routeVersion;
  if (!user) {
    showSection("access");
    return;
  }
  const target = /^#match\/(\d+)$/.exec(location.hash);
  if (target) {
    const match = await api("/matches/" + target[1]);
    if (request === routeVersion) renderMatch(match, request);
  } else if (location.hash === "#profile") {
    const history = await api("/me/history");
    if (request !== routeVersion) return;
    renderProfile(history);
    showSection("profile-page");
  } else {
    const matches = await api("/matches");
    if (request !== routeVersion) return;
    renderList(matches);
    syncProfile();
    showSection("dashboard");
  }
}

async function navigate(hash) {
  if (location.hash !== hash) history.pushState(null, "", hash);
  await renderRoute();
}

function listPlayers(players, empty, editableMatch) {
  if (!players.length) return el("p", empty);
  const list = el("ol", undefined, "roster");
  for (const player of players) {
    const row = el("li");
    const entry = el("div", undefined, "roster-entry");
    entry.append(el("span", player.name));
    if (editableMatch && player.id !== user.id) {
      const remove = button(
        "",
        () => showRemoveDialog(editableMatch, player),
        "quiet remove-player",
      );
      remove.setAttribute("aria-label", player.name + " · maçtan çıkar");
      remove.title = "Maçtan çıkar";
      const icon = el("span", undefined, "trash-icon");
      icon.setAttribute("aria-hidden", "true");
      remove.append(icon);
      entry.append(remove);
    }
    row.append(entry);
    list.append(row);
  }
  return list;
}

function showRemoveDialog(match, player) {
  const dialog = byId("remove-dialog");
  const waiting =
    player.status === "confirmed"
      ? match.participants.filter(
          (participant) => participant.status === "waiting",
        )
      : [];
  const select = byId("replacement");
  select.replaceChildren(new Option("Yedek seçin", ""));
  for (const candidate of waiting) {
    const preferences = [candidate.primaryPosition, candidate.secondaryPosition]
      .filter(Boolean)
      .map((position) => positions[position])
      .join(" / ");
    select.append(
      new Option(candidate.name + " · " + preferences, candidate.id),
    );
  }
  select.disabled = !waiting.length;
  byId("replacement-label").hidden = select.disabled;
  byId("remove-description").textContent =
    player.name + " maçtan çıkarılsın mı?";
  dialog.dataset.path = "/matches/" + match.id + "/participants/" + player.id;
  dialog.dataset.playerName = player.name;
  dialog.showModal();
  showMessage("", false, dialog);
}

function renderPitch(match) {
  const pitch = el("div", undefined, "pitch");
  for (const team of ["A", "B"]) {
    const side = el("section", undefined, "team");
    side.append(el("h2", "Takım " + team));
    let slot = 0;
    for (const row of formation) {
      const line = el("div", undefined, "formation-row");
      for (const position of row) {
        const index = slot++;
        const assignment = match.lineup.find(
          (player) => player.team === team && player.slot === index,
        );
        const name = assignment?.name || "Boş";
        const style = "slot" + (assignment ? "" : " empty");
        const canEdit =
          match.organizer && !match.completedAt && !match.cancelledAt;
        const slotPath =
          "/matches/" + match.id + "/slots/" + team + "/" + index;
        const control = canEdit
          ? button(
              "",
              () => showSlotDialog(match, team, position, assignment, slotPath),
              style,
            )
          : el("div", undefined, style);
        if (canEdit) control.dataset.slotPath = slotPath;
        control.setAttribute(
          "aria-label",
          "Takım " + team + " · " + positions[position] + " · " + name,
        );
        const abbreviation = el("b", position);
        abbreviation.title = positions[position];
        control.append(abbreviation, el("span", name));
        line.append(control);
      }
      side.append(line);
    }
    pitch.append(side);
  }
  return pitch;
}

function renderAverageList(averages) {
  const list = el("ul", undefined, "stat-list");
  for (const [key, label] of scoreCategories) {
    const item = el("li");
    item.append(el("span", label));
    const value = averages[key];
    item.append(
      el(
        "strong",
        value == null ? "No ratings yet." : value + " / 5",
        value == null ? "muted" : "",
      ),
    );
    list.append(item);
  }
  return list;
}

function renderTagBadges(tags) {
  const row = el("div", undefined, "tag-row");
  if (!tags.length) {
    row.append(el("span", "Henüz etiket yok.", "muted"));
    return row;
  }
  for (const item of tags) {
    row.append(
      el(
        "span",
        (tagLabels[item.tag] || item.tag) + " · " + item.count,
        "tag-badge",
      ),
    );
  }
  return row;
}

function renderPostMatchContent(container, matchId, results) {
  container.replaceChildren();

  if (results.canRate) {
    const formPanel = el("section", undefined, "panel stack");
    formPanel.append(el("h2", "Takım arkadaşını değerlendir"));
    const pending = results.eligibleTeammates.filter(
      (player) => !player.alreadyRated,
    );
    if (!pending.length) {
      formPanel.append(
        el("p", "Bu maçtaki tüm takım arkadaşlarını değerlendirdin.", "muted"),
      );
    } else {
      const form = el("form");
      const teammateLabel = el("label", "Takım arkadaşı");
      const teammateSelect = el("select");
      teammateSelect.name = "ratedUserId";
      teammateSelect.required = true;
      teammateSelect.append(new Option("Oyuncu seçin", ""));
      for (const teammate of pending) {
        teammateSelect.append(
          new Option(
            teammate.name + " · " + positions[teammate.position],
            teammate.userId,
          ),
        );
      }
      teammateLabel.append(teammateSelect);
      form.append(teammateLabel);

      form.append(
        el(
          "p",
          "En az bir puan veya bir etiket seçmen yeterli. Boş kategoriler ortalamaya katılmaz.",
          "muted",
        ),
      );

      const scoresGrid = el("div", undefined, "score-grid");
      for (const [key, label] of scoreCategories) {
        const scoreLabel = el("label", label);
        const select = el("select");
        select.name = key;
        select.append(new Option("Boş bırak", ""));
        for (let value = 1; value <= 5; value++) {
          select.append(new Option(String(value), String(value)));
        }
        scoreLabel.append(select);
        scoresGrid.append(scoreLabel);
      }
      form.append(scoresGrid);

      const tagsGroup = el("fieldset", undefined, "tag-grid");
      tagsGroup.append(el("legend", "Etiketler"));
      for (const [tagKey, label] of Object.entries(tagLabels)) {
        const option = el("label", undefined, "checkbox tag-option");
        const input = el("input");
        input.type = "checkbox";
        input.name = "tags";
        input.value = tagKey;
        option.append(input, el("span", label));
        tagsGroup.append(option);
      }
      form.append(tagsGroup);

      const submit = el("button", "Değerlendirmeyi gönder");
      form.append(submit);

      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const formData = new FormData(form);
        const scores = {};
        for (const [key] of scoreCategories) {
          const raw = formData.get(key);
          scores[key] = raw === "" || raw == null ? null : Number(raw);
        }
        const payload = {
          ratedUserId: Number(formData.get("ratedUserId")),
          scores,
          tags: formData.getAll("tags"),
        };
        void perform(submit, async () => {
          const updated = await api(
            "/matches/" + matchId + "/ratings",
            "POST",
            payload,
          );
          renderPostMatchContent(container, matchId, updated);
          showMessage("Değerlendirmen anonim olarak kaydedildi.");
        });
      });

      formPanel.append(form);
    }
    container.append(formPanel);
  }

  const resultsPanel = el("section", undefined, "panel stack");
  resultsPanel.append(el("h2", "Maç sonu toplu sonuçlar"));
  resultsPanel.append(
    el("p", "Bireysel oylar ve oy verenlerin kimliği gizli tutulur.", "muted"),
  );

  const teamsGrid = el("div", undefined, "columns");
  for (const team of ["A", "B"]) {
    const teamBox = el("div", undefined, "stack");
    teamBox.append(el("h3", "Takım " + team));
    const teamPlayers = results.players.filter(
      (player) => player.team === team,
    );
    if (!teamPlayers.length) {
      teamBox.append(el("p", "Atanmış oyuncu yok.", "muted"));
    }
    for (const player of teamPlayers) {
      const card = el("article", undefined, "result-card");
      const cardHead = el("div", undefined, "result-head");
      cardHead.append(
        el("strong", player.name + " · " + positions[player.position]),
      );
      cardHead.append(
        el("small", player.evaluationCount + " değerlendirme", "muted"),
      );
      card.append(
        cardHead,
        renderAverageList(player.averages),
        renderTagBadges(player.tags),
      );
      teamBox.append(card);
    }
    teamsGrid.append(teamBox);
  }
  resultsPanel.append(teamsGrid);
  container.append(resultsPanel);
}

function loadPostMatchSection(match, request) {
  const container = el("div", undefined, "stack post-match");
  container.append(el("p", "Maç sonu sonuçları yükleniyor...", "muted"));
  api("/matches/" + match.id + "/results")
    .then((results) => {
      if (request === routeVersion)
        renderPostMatchContent(container, match.id, results);
    })
    .catch((error) => {
      if (request === routeVersion) {
        container.replaceChildren(el("p", error.message, "muted"));
      }
    });
  return container;
}

function renderMatch(match, request = routeVersion) {
  const back = el("a", match.completedAt ? "← Maç geçmişi" : "← Maçlarım");
  back.href = match.completedAt ? "#profile" : "#matches";
  const heading = el("div", undefined, "match-head");
  const title = el("div");
  title.append(el("h1", match.venue), el("p", matchDate(match)));
  heading.append(title);
  const readOnly = match.completedAt || match.cancelledAt;
  if (readOnly) {
    heading.append(
      el("strong", match.cancelledAt ? "Maç iptal edildi" : "Maç tamamlandı"),
    );
  } else {
    heading.append(button("Kadroyu yenile", renderRoute, "quiet"));
  }

  const confirmed = match.participants.filter(
    (player) => player.status === "confirmed",
  );
  const waiting = match.participants.filter(
    (player) => player.status === "waiting",
  );
  const metadata = el("div", undefined, "metadata");
  metadata.append(el("span", confirmed.length + "/14 oyuncu"));
  if (match.status === "waiting") {
    metadata.append(
      el(
        "span",
        "Bekleme sırası: " +
          (waiting.findIndex((player) => player.id === user.id) + 1),
      ),
    );
  }
  if (match.shareCents != null)
    metadata.append(
      el("span", "Tahmini pay: " + money.format(match.shareCents / 100)),
    );
  if (match.inviteCode && !readOnly) {
    const invite = el("div", undefined, "invite");
    const copy = button(
      "Kopyala",
      async () => {
        try {
          await navigator.clipboard.writeText(match.inviteCode);
        } catch {
          throw new Error(
            "Davet kodu kopyalanamadı. Kodu seçip elle kopyalayabilirsin.",
          );
        }
        copy.textContent = "Kopyalandı";
      },
      "quiet copy-invite",
    );
    copy.setAttribute("aria-live", "polite");
    invite.append(el("span", "Davet kodu: " + match.inviteCode), copy);
    metadata.append(invite);
  }

  const grid = el("div", undefined, "match-grid");
  const roster = el("div", undefined, "panel stack");
  const editableMatch = match.organizer && !readOnly ? match : null;
  roster.append(
    el("h2", match.completedAt ? "Son kadro" : "Onaylı kadro"),
    listPlayers(
      match.completedAt ? match.lineup : confirmed,
      "Kadro boş.",
      editableMatch,
    ),
  );
  if (!readOnly) {
    roster.append(
      el("h2", "Bekleme listesi"),
      listPlayers(waiting, "Bekleyen oyuncu yok.", editableMatch),
    );
    if (match.status) {
      roster.append(
        button(
          "Maçtan ayrıl",
          async () => {
            if (!window.confirm("Maçtan ayrılmak istiyor musun?")) return;
            await api("/matches/" + match.id + "/leave", "POST");
            await navigate(match.organizer ? "#match/" + match.id : "#matches");
          },
          "quiet",
        ),
      );
    }
    if (match.organizer && !match.status) {
      roster.append(
        button(
          "Maçta oyna",
          async () => {
            renderMatch(
              await api("/matches/join", "POST", { code: match.inviteCode }),
            );
          },
          "quiet",
        ),
      );
    }
    if (match.organizer) {
      roster.append(
        button("Maçı tamamla", () => showCompleteDialog(match)),
        button(
          "Maçı iptal et",
          () => {
            const dialog = byId("cancel-dialog");
            dialog.dataset.matchId = match.id;
            byId("cancel-form").reset();
            dialog.showModal();
            showMessage("", false, dialog);
          },
          "quiet danger-link",
        ),
      );
    }
  }
  grid.append(renderPitch(match), roster);
  const children = [back, heading, metadata, grid];
  if (match.completedAt) children.push(loadPostMatchSection(match, request));
  byId("details").replaceChildren(...children);
  showSection("details");
}

function showSlotDialog(match, team, position, assignment, slotPath) {
  const dialog = byId("slot-dialog");
  const assigned = new Set(match.lineup.map((player) => player.userId));
  const available = match.participants.filter(
    (player) => player.status === "confirmed" && !assigned.has(player.id),
  );
  const rank = (player) =>
    player.primaryPosition === position
      ? 0
      : player.secondaryPosition === position
        ? 1
        : 2;
  available.sort((first, second) => rank(first) - rank(second));
  dialog.dataset.path = slotPath;
  dialog.dataset.remove = String(Boolean(assignment));
  byId("slot-title").textContent =
    "Takım " + team + " · " + positions[position];
  byId("player-label").hidden = Boolean(assignment) || !available.length;
  const select = byId("player");
  select.disabled = Boolean(assignment) || !available.length;
  select.replaceChildren(new Option("Oyuncu seçin", ""));
  for (const player of available) {
    const preference =
      rank(player) === 0
        ? " · Birincil tercih"
        : rank(player) === 1
          ? " · İkincil tercih"
          : "";
    select.append(new Option(player.name + preference, player.id));
  }
  const status = byId("slot-empty");
  status.hidden = !assignment && available.length > 0;
  status.textContent = assignment
    ? assignment.name + " bu pozisyondan çıkarılsın mı?"
    : "Atanabilecek onaylı oyuncu yok.";
  const save = byId("slot-save");
  save.disabled = !assignment && !available.length;
  save.textContent = assignment ? "Çıkar" : "Ata";
  dialog.showModal();
  showMessage("", false, dialog);
}

function showCompleteDialog(match, open = true) {
  const dialog = byId("complete-dialog");
  dialog.dataset.matchId = match.id;
  dialog.dataset.version = match.version;
  const review = byId("review");
  review.replaceChildren();
  for (const team of ["A", "B"]) {
    const section = el("section");
    const players = match.lineup
      .filter((player) => player.team === team)
      .map((player) => ({
        name: positions[positionBySlot[player.slot]] + ": " + player.name,
      }));
    section.append(el("h3", "Takım " + team));
    section.append(listPlayers(players, "Atanmış oyuncu yok."));
    review.append(section);
  }
  if (open) {
    dialog.showModal();
    showMessage("", false, dialog);
  }
}

for (const select of document.querySelectorAll("[data-position]")) {
  select.append(
    new Option(
      select.hasAttribute("data-optional") ? "Yok" : "Pozisyon seçin",
      "",
    ),
  );
  for (const [value, label] of Object.entries(positions))
    select.append(new Option(label, value));
}

for (const dialog of document.querySelectorAll("dialog")) {
  const message = el("p");
  message.dataset.message = "";
  message.setAttribute("role", "status");
  message.hidden = true;
  dialog.querySelector("h2").after(message);
  dialog
    .querySelector("[data-close]")
    .addEventListener("click", () => dialog.close());
}

for (const action of ["login", "register"]) {
  bindForm(action, async (data, form) => {
    await api("/" + action, "POST", data);
    user = await api("/me");
    form.reset();
    await navigate("#matches");
  });
}

byId("logout").addEventListener("click", (event) => {
  void perform(event.currentTarget, async () => {
    await api("/logout", "POST");
    user = undefined;
    await navigate("#matches");
  });
});

bindForm("create", async ({ date, time, venue, fee, play }, form) => {
  const match = await api("/matches", "POST", {
    date,
    time,
    venue,
    feeCents: fee ? Math.round(Number(fee) * 100) : null,
    play: Boolean(play),
  });
  form.reset();
  await navigate("#match/" + match.id);
});
bindForm("join", async ({ code }, form) => {
  const match = await api("/matches/join", "POST", { code });
  form.reset();
  await navigate("#match/" + match.id);
});
bindForm("profile", async (data) => {
  user = await api("/me/positions", "PATCH", data);
  syncProfile();
  showMessage(
    "Pozisyon tercihlerin kaydedildi. Geçmiş maç kayıtları değişmez.",
  );
});
bindForm("slot-form", async ({ player }) => {
  const dialog = byId("slot-dialog");
  const path = dialog.dataset.path;
  const match = await api(path, "PUT", {
    userId: dialog.dataset.remove === "true" ? null : Number(player),
  });
  dialog.close();
  renderMatch(match);
  byId("details")
    .querySelector(`[data-slot-path="${CSS.escape(path)}"]`)
    ?.focus({ preventScroll: true });
});
bindForm("remove-form", async ({ replacement }) => {
  const dialog = byId("remove-dialog");
  const replacementId = replacement ? Number(replacement) : null;
  const match = await api(dialog.dataset.path, "DELETE", { replacementId });
  dialog.close();
  renderMatch(match);
  let message = dialog.dataset.playerName + " maçtan çıkarıldı.";
  const promoted = match.participants.find(
    (player) => player.id === replacementId,
  );
  if (promoted) message += " " + promoted.name + " kadroya alındı.";
  showMessage(message);
});
bindForm("complete-form", async () => {
  const dialog = byId("complete-dialog");
  const path = "/matches/" + dialog.dataset.matchId;
  try {
    const match = await api(path + "/complete", "POST", {
      version: Number(dialog.dataset.version),
    });
    dialog.close();
    renderMatch(match);
  } catch (error) {
    if (error.status === 409) {
      const match = await api(path);
      renderMatch(match);
      if (match.completedAt || match.cancelledAt) dialog.close();
      else showCompleteDialog(match, false);
    }
    throw error;
  }
});

bindForm("cancel-form", async ({ confirmation }) => {
  const dialog = byId("cancel-dialog");
  const match = await api(
    "/matches/" + dialog.dataset.matchId + "/cancel",
    "POST",
    { confirmation },
  );
  dialog.close();
  renderMatch(match);
});

window.addEventListener("hashchange", () => {
  showMessage("");
  renderRoute().catch(async (error) => {
    try {
      if (user) await navigate("#matches");
      showMessage(error.message, true);
    } catch (routeError) {
      showMessage(routeError.message, true);
    }
  });
});

async function start() {
  try {
    user = await api("/me");
  } catch (error) {
    if (error.status !== 401) throw error;
  }
  try {
    await renderRoute();
  } catch (error) {
    if (user && [403, 404].includes(error.status)) {
      await navigate("#matches");
      showMessage(error.message, true);
      return;
    }
    throw error;
  }
}
start().catch((error) => showMessage(error.message, true));
