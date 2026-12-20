// O que roda no navegador: recebe os avisos do servidor e desenha a tela.
const socket = io();
const $ = id => document.getElementById(id);
const LEVELS = [{ id: "facil", name: "Fácil" }, { id: "medio", name: "Média" }, { id: "dificil", name: "Difícil" }];

const MODES = [{ id: "todos", name: "Todos contra todos" }, { id: "duplas", name: "Duplas 2x2" }, { id: "milhao", name: "Show do Milhão" }];
const MODE_NOTES = {
  duplas: "No 2x2 são 20 perguntas misturando todos os temas.",
  milhao: "15 perguntas de todos os temas, cada vez mais difíceis, com 15 segundos cada. Vale até R$ 1 milhão."
};
const TEAMS = { a: "Vermelho", b: "Verde" };

let timerId = null;
let myChoice = null; // posição da opção que escolhi, ou null
let hostId = null;
let inLobby = new Set(); // quem já apareceu na sala (para animar só quem chega)
let results = []; // meu resultado em cada pergunta: "ok" ou "bad" (acende as lâmpadas)
let question = { n: 0, total: 0 }; // pergunta em que estamos
let lastTeams = null; // placar dos times na rodada anterior
let countdownId = null;
// Show do Milhão
let gameMode = "todos";
let roomSize = 1;      // quantas pessoas estão na sala
let myMoney = 0;
let helps = {};        // ajudas que ainda não usei
let bet = false;       // apostei "dobrar ou nada" nesta pergunta
let skipped = false;   // pulei esta pergunta
let phase = "done";    // "bet" (antes das alternativas), "question" ou "done"
let prize = 0;         // quanto vale a pergunta atual

// cor da etiqueta de cada tema
const THEME_COLORS = { "Ciência": "#5ee0ff", "Geografia": "#6ee7a8", "História": "#ffab6b", "Conhecimentos gerais": "#ffd23f", "Futebol": "#c6f45a" };

// começa com um boneco sorteado; a pessoa pode trocar
const avatarIds = Object.keys(AVATARES);
let myAvatar = avatarIds[Math.floor(Math.random() * avatarIds.length)];

// quem pediu menos movimento no aparelho não vê as animações
const calm = window.matchMedia("(prefers-reduced-motion: reduce)");

// ---------- ajudantes de tela ----------

// mostra uma tela e esconde as outras
function show(screen) {
  for (const id of ["home", "lobby", "versus", "game", "end"]) $(id).classList.toggle("hidden", id !== screen);
  window.scrollTo(0, 0);
}

function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text; // textContent nunca vira HTML
  return el;
}

// o innerHTML aqui só recebe os desenhos de avatares.js, nunca algo digitado
function avatarEl(id, className = "boneco") {
  const el = element("span", className);
  el.innerHTML = desenharAvatar(id);
  return el;
}

const displayName = player => (player.id === socket.id ? "Você" : player.name);

// botões para escolher o boneco, na tela inicial
function drawPicker() {
  $("picker").replaceChildren(...avatarIds.map(id => {
    const button = element("button", id === myAvatar ? "escolha on" : "escolha");
    button.type = "button"; // para não enviar o formulário
    button.title = AVATARES[id].nome;
    button.setAttribute("aria-pressed", id === myAvatar);
    button.append(avatarEl(id));
    button.onclick = () => {
      myAvatar = id;
      drawPicker();
    };
    return button;
  }));
}

// botões de tema e de dificuldade
function drawChoices(box, items, chosen, event) {
  box.replaceChildren(...items.map(item => {
    const button = element("button", item.id === chosen ? "pilula on" : "pilula", item.name);
    button.setAttribute("aria-pressed", item.id === chosen);
    button.disabled = hostId !== socket.id; // os outros só veem o que foi escolhido
    button.onclick = () => socket.emit(event, item.id);
    return button;
  }));
}

// 1500 -> "R$ 1,5 mil"
function money(value) {
  const number = n => n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
  if (value >= 1e6) return `R$ ${number(value / 1e6)} ${value >= 2e6 ? "milhões" : "milhão"}`;
  if (value >= 1000) return `R$ ${number(value / 1000)} mil`;
  return `R$ ${value}`;
}
const amount = value => (gameMode === "milhao" ? money(value) : `${value} pts`);

// ---------- sala ----------

// um jogador na sala: boneco e nome
function memberItem(player) {
  const item = element("li", inLobby.has(player.id) ? "" : "chegou");
  item.append(avatarEl(player.avatar), element("span", "nome", displayName(player)));
  return item;
}

// no 2x2, uma caixa por time, mostrando as vagas que faltam
function drawTeams(players, visible) {
  $("teams").classList.toggle("hidden", !visible);
  if (!visible) return $("teams").replaceChildren();
  $("teams").replaceChildren(...Object.entries(TEAMS).map(([team, name]) => {
    const box = element("div", `time time-${team}`);
    const list = element("ul", "turma");
    const members = players.filter(player => player.team === team);
    list.append(...members.map(memberItem));
    for (let i = members.length; i < 2; i++) list.append(element("li", "vaga", "vaga"));
    box.append(element("h2", "", `Time ${name}`), list);
    return box;
  }));
}

// ---------- times ----------

// os bonecos de cada time nas pontas do cabo de guerra
function drawPullers(players) {
  for (const team of Object.keys(TEAMS)) {
    $(`pull-${team}`).replaceChildren(...players.filter(p => p.team === team).map(p => avatarEl(p.avatar)));
  }
}

// cabo de guerra: o laço vai para o lado do time que está na frente
function drawTug(teams) {
  $("tug").classList.toggle("hidden", !teams);
  if (!teams) return;
  for (const team of Object.keys(TEAMS)) {
    $(`pts-${team}`).textContent = teams[team];
    const side = $(`pts-${team}`).parentElement;
    side.classList.remove("puxou");
    if (lastTeams && teams[team] > lastTeams[team]) {
      void side.offsetWidth; // força o navegador a recomeçar a animação
      side.classList.add("puxou");
    }
  }
  // 1500 pontos de vantagem levam o laço até o fim da corda
  const pull = Math.max(-1, Math.min(1, (teams.b - teams.a) / 1500));
  $("knot").style.left = `${50 + pull * 44}%`;
  lastTeams = { ...teams };
}

// apresentação dos times, com contagem regressiva
function drawVersus(players, seconds) {
  for (const [team, name] of Object.entries(TEAMS)) {
    const list = element("ul", "turma");
    list.append(...players.filter(p => p.team === team).map(player => {
      const item = element("li");
      item.append(avatarEl(player.avatar), element("span", "nome", displayName(player)));
      return item;
    }));
    $(`vs-${team}`).replaceChildren(element("h2", "", `Time ${name}`), list);
  }
  let left = Math.floor(seconds);
  const tick = () => {
    $("countdown").replaceChildren(element("span", "", left > 0 ? left : "Já!"));
    if (left-- <= 0) clearInterval(countdownId);
  };
  clearInterval(countdownId);
  tick();
  countdownId = setInterval(tick, 1000);
}

// uma lâmpada para cada pergunta
function drawProgress() {
  $("progress").replaceChildren(...Array.from({ length: question.total }, (_, i) =>
    element("i", results[i] || (i === question.n - 1 ? "agora" : ""))));
}

// quem ganhou, no fim do 2x2
function drawTeamResult(players, teams) {
  $("teamresult").classList.toggle("hidden", !teams);
  if (!teams) return;
  const order = teams.b > teams.a ? ["b", "a"] : ["a", "b"];
  const title = teams.a === teams.b ? "Empate!" : `Time ${TEAMS[order[0]]} venceu!`;
  const cards = order.map(team => {
    const card = element("div", `time time-${team}`);
    const list = element("ul", "turma");
    list.append(...players.filter(player => player.team === team).map(player => {
      const item = element("li");
      item.append(avatarEl(player.avatar), element("span", "nome", displayName(player)));
      return item;
    }));
    card.append(element("h2", "", `Time ${TEAMS[team]}`), element("strong", "", `${teams[team]} pts`), list);
    return card;
  });
  $("teamresult").replaceChildren(element("p", "titulo", title), ...cards);
}

// ---------- placar ----------

// uma linha do placar: posição, boneco, nome, barra e pontos
function scoreRow(player, position, best) {
  const row = element("li", player.id === socket.id ? "eu" : "");
  const who = element("span", "quem");
  who.append(element("span", "nome", displayName(player)));
  if (player.team) {
    row.classList.add(`time-${player.team}`);
    who.append(element("small", "de-time", TEAMS[player.team]));
  }
  if (player.exits) who.append(element("small", "saiu", `saiu da tela ${player.exits}x`));
  const track = element("span", "barrinha");
  const fill = element("i");
  fill.style.width = `${(player.score / best) * 100}%`;
  track.append(fill);
  who.append(track);
  const values = element("span", "valores"); // o ganho da rodada fica em cima do total
  values.append(element("span", "pts", amount(player.score)));
  row.append(element("span", "pos", `${position}º`), avatarEl(player.avatar), who, values);
  return row;
}

// faz o número subir de "from" até "to"
function countUp(el, from, to) {
  const start = performance.now();
  const step = now => {
    const progress = Math.min(1, (now - start) / 700);
    el.textContent = amount(Math.round(from + (to - from) * progress));
    if (progress < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// placar de fim de rodada: aparece na ordem antiga e as linhas trocam de lugar
function drawRound(players) {
  const list = $("rank");
  const best = Math.max(1, ...players.map(p => p.score));
  // coloca o "+120" de quem pontuou nesta rodada
  const withGain = (row, gained) => {
    if (gained) {
      const sign = gained > 0 ? "+" : "−";
      const value = gameMode === "milhao" ? money(Math.abs(gained)) : Math.abs(gained);
      row.querySelector(".pts").before(element("span", gained > 0 ? "ganho" : "ganho perdeu", sign + value));
    }
    return row;
  };
  if (calm.matches) return list.replaceChildren(...players.map((p, i) => withGain(scoreRow(p, i + 1, best), p.gained)));

  const before = [...players].sort((a, b) => (b.score - b.gained) - (a.score - a.gained));
  const rows = new Map(before.map((player, i) => {
    const row = scoreRow({ ...player, score: player.score - player.gained }, i + 1, best);
    return [player.id, withGain(row, player.gained)];
  }));
  list.replaceChildren(...rows.values());

  setTimeout(() => {
    if (!list.firstChild?.isConnected) return; // já veio a próxima pergunta
    const oldTop = new Map([...rows].map(([id, row]) => [id, row.getBoundingClientRect().top]));
    list.replaceChildren(...players.map(player => rows.get(player.id)));
    players.forEach((player, i) => {
      const row = rows.get(player.id);
      row.querySelector(".pos").textContent = `${i + 1}º`;
      row.querySelector(".barrinha i").style.width = `${(player.score / best) * 100}%`;
      countUp(row.querySelector(".pts"), player.score - player.gained, player.score);
      const moved = oldTop.get(player.id) - row.getBoundingClientRect().top;
      if (moved) row.animate([{ transform: `translateY(${moved}px)` }, { transform: "none" }], { duration: 500, easing: "ease-in-out" });
    });
    list.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, 800);
}

// ---------- fim de jogo ----------

const secondsText = seconds => (seconds === null ? "—" : `${seconds.toFixed(1).replace(".", ",")} s`);

// tabela com todos os jogadores
function drawTable(players, total) {
  $("final").replaceChildren(...players.map((player, i) => {
    const row = element("tr", player.id === socket.id ? "eu" : "");
    const who = element("td");
    const line = element("span", "jogador");
    line.append(element("span", "pos", `${i + 1}º`), avatarEl(player.avatar, "mini"), element("span", "nome", displayName(player)));
    who.append(line);
    if (player.team) who.append(element("small", `de-time time-${player.team}`, TEAMS[player.team]));
    if (player.exits) who.append(element("small", "saiu", `saiu da tela ${player.exits}x`));
    row.append(who, element("td", "", gameMode === "milhao" ? money(player.score) : player.score), element("td", "", `${player.hits}/${total}`), element("td", "", secondsText(player.fastest)));
    return row;
  }));
}

// destaques da partida, calculados a partir do placar
function drawHighlights(players, total) {
  const hits = players.reduce((sum, player) => sum + player.hits, 0);
  const items = [["A turma acertou", `${Math.round((hits / (players.length * total)) * 100)}% das respostas`]];

  const quick = players.filter(p => p.fastest !== null).sort((a, b) => a.fastest - b.fastest)[0];
  if (quick) items.push(["Acerto mais rápido", `${displayName(quick)}, em ${secondsText(quick.fastest)}`]);

  const streak = [...players].sort((a, b) => b.bestStreak - a.bestStreak)[0];
  if (streak?.bestStreak > 1) items.push(["Maior sequência", `${displayName(streak)}, ${streak.bestStreak} seguidas`]);

  $("highlights").replaceChildren(...items.map(([title, value]) => {
    const item = element("div");
    item.append(element("dt", "", title), element("dd", "", value));
    return item;
  }));
}

// tema, pódio (ou times), tabela e destaques
function drawEnd({ board: players, teams, theme, level, total, mode }) {
  gameMode = mode;
  $("scoreHead").textContent = mode === "milhao" ? "Prêmio" : "Pontos";
  drawTeamResult(players, teams);
  $("podium").classList.toggle("hidden", !!teams);
  const levelName = LEVELS.find(item => item.id === level)?.name.toLowerCase();
  $("matchinfo").textContent = mode === "milhao"
    ? `Show do Milhão com todos os temas, ${total} perguntas.`
    : `Tema: ${theme}. Dificuldade ${levelName}, ${total} perguntas.`;
  drawTable(players, total);
  drawHighlights(players, total);
  const steps = [1, 0, 2].filter(i => players[i]).map(i => { // 2º, 1º, 3º
    const player = players[i];
    const step = element("div", `degrau lugar${i + 1}`);
    step.append(avatarEl(player.avatar), element("span", "nome", displayName(player)), element("span", "pts", amount(player.score)));
    if (player.exits) step.append(element("small", "saiu", `saiu da tela ${player.exits}x`));
    step.append(element("span", "bloco", `${i + 1}º`));
    return step;
  });
  $("podium").replaceChildren(...steps);
}

// chuva de bandeirinhas para comemorar
function celebrate() {
  if (calm.matches) return;
  const colors = ["#ffd23f", "#e63946", "#2fbf71", "#4da3ff", "#fff"];
  for (let i = 0; i < 40; i++) {
    const flag = element("i", "confete");
    flag.style.left = `${Math.random() * 100}vw`;
    flag.style.background = colors[i % colors.length];
    flag.style.animationDelay = `${1 + Math.random() * 1.2}s`;
    flag.onanimationend = () => flag.remove();
    document.body.append(flag);
  }
}

// só quem criou a sala vê o botão de jogar de novo
function updateEndScreen() {
  const isHost = hostId === socket.id;
  $("again").classList.toggle("hidden", !isHost);
  $("endwait").textContent = isHost ? "" : "Esperando quem criou a sala...";
}

// relógio redondo: o aro esvazia e o número conta os segundos
function startClock(seconds) {
  const total = seconds * 1000;
  const end = Date.now() + total;
  const draw = () => {
    const left = Math.max(0, end - Date.now());
    $("timer").style.setProperty("--p", (left / total) * 100);
    $("seconds").textContent = Math.ceil(left / 1000);
    $("timer").classList.toggle("acabando", left > 0 && left <= 3000);
    if (left === 0) clearInterval(timerId);
  };
  clearInterval(timerId);
  draw();
  timerId = setInterval(draw, 100);
}

// ---------- Show do Milhão ----------

// liga e desliga os botões de ajuda conforme o momento da pergunta
function drawHelps() {
  const locked = [...$("opts").children].every(button => button.disabled);
  for (const button of $("helps").children) {
    const kind = button.dataset.help;
    const open = kind === "bet"
      ? phase === "bet" && !bet
      : phase === "question" && !locked && !(kind === "skip" && bet) && !(kind === "crowd" && roomSize < 2);
    button.disabled = !(helps[kind] && open);
    button.classList.toggle("usada", !helps[kind]);
  }
}

// o que está em jogo nesta pergunta
function drawStake() {
  if (skipped) $("stake").textContent = "Você pulou: seu dinheiro fica como está.";
  else if (bet) $("stake").textContent = `Dobrar ou nada: acertando, você vai a ${money((myMoney + prize) * 2)}. Errando, fica sem nada.`;
  else {
    const wrong = Math.floor(myMoney / 2);
    $("stake").textContent = `Vale ${money(prize)}. Acertando, você vai a ${money(myMoney + prize)}. Errando, ${myMoney ? `cai para ${money(wrong)}` : "não perde nada"}.`;
  }
}

// a escada mostra o valor de cinco perguntas, com a atual no meio
function drawLadder(ladder) {
  const first = Math.max(0, Math.min(question.n - 3, ladder.length - 5));
  $("ladder").replaceChildren(...ladder.slice(first, first + 5).map((value, i) => {
    const step = first + i;
    const state = step === question.n - 1 ? "agora" : step < question.n - 1 ? "passou" : "";
    return element("li", state, money(value).replace("R$ ", ""));
  }));
}

// sem a lista de alternativas, mostra quatro faixas fechadas (momento da aposta)
function drawOptions(opts) {
  $("opts").replaceChildren(...(opts || ["", "", "", ""]).map((text, i) => {
    const button = element("button", opts ? "opt" : "opt fechada");
    button.style.setProperty("--i", i); // cada opção entra um pouco depois da outra
    button.append(element("span", "num", i + 1), text);
    button.disabled = !opts;
    button.onclick = () => {
      myChoice = i;
      button.classList.add("mine");
      socket.emit("answer", i);
    };
    return button;
  }));
}

// ---------- tela do celular acesa (Wake Lock) ----------

let wakeLock = null;
let keepAwake = false; // true enquanto a partida está rolando

async function holdScreen() {
  keepAwake = true;
  // nem todo navegador tem o recurso, e só dá para pedir com a página visível
  if (!navigator.wakeLock || wakeLock || document.visibilityState !== "visible") return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.onrelease = () => { wakeLock = null; };
    if (!keepAwake) wakeLock.release(); // a partida acabou enquanto o pedido andava
  } catch {
    // o celular pode recusar (bateria fraca, por exemplo): o jogo segue normal
  }
}

function releaseScreen() {
  keepAwake = false;
  wakeLock?.release();
}

// o navegador solta o Wake Lock quando a pessoa sai da aba: na volta, pede de novo
document.addEventListener("visibilitychange", () => {
  if (keepAwake && document.visibilityState === "visible") holdScreen();
});

// ---------- anti-cola ----------

// avisa quando a pessoa vai para outro app ou aba (o servidor decide se conta)
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") socket.emit("away");
});

// ---------- o que o jogador faz ----------

drawPicker();

$("createForm").onsubmit = event => {
  event.preventDefault(); // sem isso o formulário recarrega a página
  socket.emit("create", { name: $("name").value, avatar: myAvatar });
};
$("joinForm").onsubmit = event => {
  event.preventDefault();
  socket.emit("join", { code: $("code").value, name: $("name").value, avatar: myAvatar });
};
$("start").onclick = () => socket.emit("start");
$("swap").onclick = () => socket.emit("swapTeams");
$("again").onclick = () => socket.emit("again");
for (const button of $("helps").children) button.onclick = () => socket.emit("help", button.dataset.help);

// ---------- o que o servidor avisa ----------

socket.on("problem", message => { $("err").textContent = message; });

socket.on("disconnect", () => {
  clearInterval(timerId);
  clearInterval(countdownId);
  releaseScreen();
  inLobby = new Set();
  show("home");
  $("err").textContent = "A conexão caiu. Crie ou entre numa sala de novo.";
});

socket.on("host", id => {
  hostId = id;
  updateEndScreen();
});

socket.on("lobby", room => {
  releaseScreen();
  show("lobby");
  hostId = room.host;
  const isHost = hostId === socket.id;
  $("err").textContent = "";
  $("roomcode").textContent = room.code;
  const teamMode = room.mode === "duplas";
  drawTeams(room.players, teamMode);
  gameMode = room.mode;
  roomSize = room.players.length;
  // no 2x2 e no Show do Milhão não se escolhe tema: entram todos
  const mixed = room.mode !== "todos";
  $("themes").classList.toggle("hidden", mixed);
  $("themes").previousElementSibling.classList.toggle("hidden", mixed);
  $("mixinfo").classList.toggle("hidden", !mixed);
  $("mixinfo").textContent = MODE_NOTES[room.mode] || "";
  // no Show do Milhão a dificuldade sobe sozinha
  $("levels").classList.toggle("hidden", room.mode === "milhao");
  $("levelsLabel").classList.toggle("hidden", room.mode === "milhao");
  // no 2x2, a lista solta só mostra quem ficou sem time
  $("players").replaceChildren(...room.players.filter(player => !player.team).map(memberItem));
  inLobby = new Set(room.players.map(player => player.id));
  drawChoices($("modes"), MODES, room.mode, "mode");
  drawChoices($("themes"), room.themes, room.theme, "theme");
  drawChoices($("levels"), LEVELS, room.level, "level");
  $("start").classList.toggle("hidden", !isHost);
  const missing = teamMode ? 4 - room.players.length : 0;
  $("start").disabled = missing !== 0;
  $("swap").classList.toggle("hidden", !(isHost && teamMode && missing === 0));
  if (missing > 0) $("wait").textContent = `O 2x2 precisa de 4 jogadores. ${missing === 1 ? "Falta 1" : `Faltam ${missing}`}.`;
  else if (missing < 0) $("wait").textContent = "O 2x2 é só com 4 jogadores. Tem gente sobrando.";
  else $("wait").textContent = isHost ? "" : "Esperando quem criou a sala começar...";
});

socket.on("versus", ({ board, seconds }) => {
  holdScreen();
  show("versus");
  lastTeams = null;
  drawVersus(board, seconds);
  drawPullers(board);
});

socket.on("question", data => {
  holdScreen();
  clearInterval(countdownId);
  show("game");
  myChoice = null;
  question = { n: data.n, total: data.total };
  gameMode = data.mode;
  const million = gameMode === "milhao";
  bet = false;
  skipped = false;
  phase = data.opts ? "question" : "bet";
  if (data.n === 1) {
    myMoney = 0;
    helps = { skip: true, half: true, crowd: true, bet: true };
    $("score").textContent = amount(0);
    results = [];
    lastTeams = null;
  }
  $("myavatar").innerHTML = desenharAvatar(myAvatar);
  $("theme").textContent = data.theme;
  $("theme").classList.toggle("hidden", million); // no Show do Milhão o jogador não vê o tema
  $("theme").style.setProperty("--cor-tema", THEME_COLORS[data.theme] || "#ffd23f");
  $("count").textContent = `${data.n} de ${data.total}`;
  drawProgress();
  // recria o elemento da pergunta para a animação de entrada rodar de novo
  const banner = $("question").cloneNode(false);
  banner.textContent = data.text;
  $("question").replaceWith(banner);
  $("msg").textContent = "";
  $("msg").className = "";
  $("answered").replaceChildren();
  $("rank").replaceChildren();
  drawOptions(data.opts);
  for (const id of ["stake", "helps", "ladder"]) $(id).classList.toggle("hidden", !million);
  if (million) {
    prize = data.ladder[data.n - 1];
    drawStake();
    drawHelps();
    drawLadder(data.ladder);
    if (!data.opts) $("msg").textContent = "As alternativas já vêm. Quer dobrar ou nada?";
  }
  drawTug(data.teams);
  startClock(data.time);
});

// no Show do Milhão, as alternativas chegam depois do tempo da aposta
socket.on("options", ({ opts, time }) => {
  phase = "question";
  $("msg").textContent = "";
  drawOptions(opts);
  drawHelps();
  startClock(time);
});

socket.on("helpUsed", ({ kind, remove }) => {
  helps[kind] = false;
  const buttons = [...$("opts").children];
  if (kind === "bet") bet = true;
  if (kind === "half") {
    for (const i of remove) {
      buttons[i].classList.add("fora");
      buttons[i].disabled = true;
    }
  }
  if (kind === "skip") {
    skipped = true;
    for (const button of buttons) button.disabled = true;
    $("msg").textContent = "Pergunta pulada. Esperando os outros...";
  }
  drawStake();
  drawHelps();
});

// ajuda da sala: quantos marcaram cada alternativa
socket.on("crowd", votes => {
  [...$("opts").children].forEach((button, i) => {
    button.querySelector(".votos")?.remove();
    button.append(element("span", "votos", votes[i] === 1 ? "1 voto" : `${votes[i]} votos`));
  });
});

socket.on("locked", () => {
  for (const button of $("opts").children) button.disabled = true;
  $("msg").textContent = "Resposta enviada. Esperando os outros...";
  drawHelps();
});

socket.on("answered", ({ done, total }) => {
  if (!done.length) return $("answered").replaceChildren();
  const faces = done.map(player => {
    const item = element("span", "ja");
    item.append(avatarEl(player.avatar, "mini"), displayName(player));
    return item;
  });
  $("answered").replaceChildren(element("p", "aviso", `Já responderam (${done.length} de ${total})`), ...faces);
});

socket.on("reveal", data => {
  clearInterval(timerId);
  $("answered").replaceChildren();
  [...$("opts").children].forEach((button, i) => {
    button.disabled = true;
    const number = button.querySelector(".num");
    if (i === data.correct) {
      button.classList.add("ok");
      number.textContent = "✓";
    } else if (i === myChoice) {
      button.classList.add("bad");
      number.textContent = "✕";
    } else {
      button.classList.add("dim");
    }
  });
  const me = data.board.find(player => player.id === socket.id);
  const right = myChoice === data.correct;
  results[question.n - 1] = skipped ? "pulou" : right ? "ok" : "bad";
  drawProgress();
  phase = "done";
  $("stake").classList.add("hidden");
  $("helps").classList.add("hidden");
  const missed = myChoice === null ? "Acabou o tempo" : "Errou";
  if (skipped) $("msg").textContent = "Você pulou";
  else if (gameMode !== "milhao") $("msg").textContent = right ? `Acertou! +${me.gained}` : missed;
  else $("msg").textContent = right ? `Acertou! +${money(me.gained)}` : `${missed}. Ficou com ${money(me.score)}`;
  $("msg").className = skipped ? "" : right ? "acertou" : "errou";
  if (me) myMoney = me.score;
  drawPullers(data.board);
  drawTug(data.teams);
  drawRound(data.board);
  if (me) $("score").textContent = amount(me.score);
});

socket.on("end", match => {
  releaseScreen();
  show("end");
  drawEnd(match);
  updateEndScreen();
  celebrate();
});
