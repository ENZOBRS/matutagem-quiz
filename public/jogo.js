// O que roda no navegador: recebe os avisos do servidor e desenha a tela.
const socket = io();
const $ = id => document.getElementById(id);
const LEVELS = [{ id: "facil", name: "Fácil" }, { id: "medio", name: "Média" }, { id: "dificil", name: "Difícil" }];

let timerId = null;
let myChoice = null; // posição da opção que escolhi, ou null
let hostId = null;

// ---------- ajudantes de tela ----------

// mostra uma tela e esconde as outras
function show(screen) {
  for (const id of ["home", "lobby", "game", "end"]) $(id).classList.toggle("hidden", id !== screen);
  window.scrollTo(0, 0);
}

function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text; // textContent nunca vira HTML
  return el;
}

const displayName = player => (player.id === socket.id ? "Você" : player.name);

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

function drawScoreboard(list, players) {
  list.replaceChildren(...players.map((player, i) => {
    const row = element("li");
    const who = element("span", "", `${i + 1}. ${displayName(player)}`);
    if (player.exits) who.append(element("small", "saiu", `saiu da tela ${player.exits}x`));
    row.append(who, element("span", "", `${player.score} pts`));
    return row;
  }));
}

// só quem criou a sala vê o botão de jogar de novo
function updateEndScreen() {
  const isHost = hostId === socket.id;
  $("again").classList.toggle("hidden", !isHost);
  $("endwait").textContent = isHost ? "" : "Esperando quem criou a sala...";
}

function startTimerBar(seconds) {
  const total = seconds * 1000;
  const end = Date.now() + total;
  clearInterval(timerId);
  $("timer").style.width = "100%";
  timerId = setInterval(() => {
    const left = Math.max(0, end - Date.now());
    $("timer").style.width = `${(left / total) * 100}%`;
    if (left === 0) clearInterval(timerId);
  }, 100);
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

$("createForm").onsubmit = event => {
  event.preventDefault(); // sem isso o formulário recarrega a página
  socket.emit("create", $("name").value);
};
$("joinForm").onsubmit = event => {
  event.preventDefault();
  socket.emit("join", { code: $("code").value, name: $("name").value });
};
$("start").onclick = () => socket.emit("start");
$("again").onclick = () => socket.emit("again");

// ---------- o que o servidor avisa ----------

socket.on("problem", message => { $("err").textContent = message; });

socket.on("disconnect", () => {
  clearInterval(timerId);
  releaseScreen();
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
  $("players").textContent = "Na sala: " + room.players.map(displayName).join(", ");
  drawChoices($("themes"), room.themes, room.theme, "theme");
  drawChoices($("levels"), LEVELS, room.level, "level");
  $("start").classList.toggle("hidden", !isHost);
  $("wait").textContent = isHost ? "" : "Esperando quem criou a sala começar...";
});

socket.on("question", data => {
  holdScreen();
  show("game");
  myChoice = null;
  if (data.n === 1) $("score").textContent = "0 pts";
  $("count").textContent = `${data.theme} · ${data.n} de ${data.total}`;
  $("question").textContent = data.text;
  $("msg").textContent = "";
  $("answered").textContent = "";
  $("rank").replaceChildren();
  $("opts").replaceChildren(...data.opts.map((text, i) => {
    const button = element("button", "opt");
    button.append(element("span", "num", i + 1), text);
    button.onclick = () => {
      myChoice = i;
      button.classList.add("mine");
      socket.emit("answer", i);
    };
    return button;
  }));
  startTimerBar(data.time);
});

socket.on("locked", () => {
  for (const button of $("opts").children) button.disabled = true;
  $("msg").textContent = "Resposta enviada. Esperando os outros...";
});

socket.on("answered", ({ done, total }) => {
  const names = done.map(displayName).join(", ");
  $("answered").textContent = done.length ? `Já responderam (${done.length} de ${total}): ${names}` : "";
});

socket.on("reveal", data => {
  clearInterval(timerId);
  $("answered").textContent = "";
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
  if (myChoice === null) $("msg").textContent = "Acabou o tempo.";
  else $("msg").textContent = myChoice === data.correct ? "Acertou!" : "Errou.";
  drawScoreboard($("rank"), data.board);
  const me = data.board.find(player => player.id === socket.id);
  if (me) $("score").textContent = `${me.score} pts`;
});

socket.on("end", players => {
  releaseScreen();
  show("end");
  drawScoreboard($("final"), players);
  updateEndScreen();
});
