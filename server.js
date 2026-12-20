// O servidor é o juiz: guarda as salas, sorteia as perguntas e conta os pontos.
const fs = require("fs");
const path = require("path");
const http = require("http");
const express = require("express");
const { Server } = require("socket.io");

// ---------- regras da partida ----------
const SECONDS_PER_QUESTION = 10;
const REVEAL_MS = 4000; // pausa mostrando a resposta certa
const QUESTIONS_PER_GAME = 10;
const QUESTIONS_TEAM_GAME = 20; // o 2x2 é mais longo e mistura todos os temas
const VERSUS_MS = 3500; // apresentação dos times antes da primeira pergunta
const POINTS_CORRECT = 100;
const POINTS_PER_SECOND_LEFT = 4; // bônus de rapidez
const LEVELS = ["facil", "medio", "dificil"]; // os mesmos nomes usados nas perguntas
const DEFAULT_LEVEL = "medio";
const DEFAULT_THEME = "conhecimentos-gerais";
const MODES = ["todos", "duplas"]; // todos contra todos, ou 2x2
const TEAM_PLAYERS = 4; // o 2x2 precisa de exatamente 4
// com 4 jogadores só existem 3 jeitos de formar as duplas (times "a" e "b")
const PAIRINGS = [["a", "a", "b", "b"], ["a", "b", "a", "b"], ["a", "b", "b", "a"]];
const AVATAR_IDS = Object.keys(require("./public/avatares.js"));

// ---------- temas: cada arquivo de perguntas/ vira um ----------
const themes = new Map();
const themesDir = path.join(__dirname, "perguntas");
for (const file of fs.readdirSync(themesDir)) {
  if (file.endsWith(".js")) themes.set(path.basename(file, ".js"), require(path.join(themesDir, file)));
}

const app = express();
app.use(express.static(path.join(__dirname, "public")));
const server = http.createServer(app);
const io = new Server(server);

const rooms = new Map(); // código da sala -> sala

// ---------- ajudantes ----------

// O que vem do navegador pode ser qualquer coisa. Só aceitamos texto.
const asText = value => (typeof value === "string" ? value.trim() : "");
const asAvatar = value => (AVATAR_IDS.includes(value) ? value : AVATAR_IDS[0]);

// embaralha uma cópia da lista (método Fisher-Yates)
function shuffle(list) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function newCode() {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // sem I e O, que parecem 1 e 0
  let code;
  do {
    code = Array.from({ length: 4 }, () => letters[Math.floor(Math.random() * letters.length)]).join("");
  } while (rooms.has(code));
  return code;
}

// perguntas de um tema, no nível pedido, embaralhadas e com o nome do tema
const themeQuestions = (theme, level) =>
  shuffle(theme.perguntas.filter(question => question.nivel === level)).map(question => ({ ...question, tema: theme.tema }));

// tira uma de cada tema por vez, para nenhum tema dominar a partida
function mixThemes(level, count) {
  const piles = shuffle([...themes.values()]).map(theme => themeQuestions(theme, level));
  const picked = [];
  while (picked.length < count && piles.some(pile => pile.length)) {
    for (const pile of piles) if (pile.length && picked.length < count) picked.push(pile.pop());
  }
  return shuffle(picked);
}

// jogadores do maior para o menor placar
function scoreboard(room) {
  return [...room.players]
    .map(([id, { name, avatar, team, score, gained, exits, hits, bestStreak, fastest }]) =>
      ({ id, name, avatar, team, score, gained, exits, hits, bestStreak, fastest }))
    .sort((a, b) => b.score - a.score);
}

// pontos e estatísticas de um jogador no começo de uma partida
const freshStats = () => ({
  score: 0, gained: 0, exits: 0, leftAt: -1,
  hits: 0,       // quantas acertou
  streak: 0,     // acertos seguidos agora
  bestStreak: 0, // maior sequência de acertos
  fastest: null  // acerto mais rápido, em segundos
});

// placar dos times, ou null quando é todos contra todos
const teamScores = room => (room.mode === "duplas" ? room.teamScore : null);

// no 2x2, o time sai da ordem de entrada e da formação de duplas escolhida
function assignTeams(room) {
  [...room.players.values()].forEach((player, i) => {
    player.team = room.mode === "duplas" ? PAIRINGS[room.pairing][i] ?? null : null;
  });
}

function sendLobby(room) {
  assignTeams(room);
  io.to(room.code).emit("lobby", {
    code: room.code,
    host: room.host,
    players: scoreboard(room),
    themes: [...themes].map(([id, theme]) => ({ id, name: theme.tema })),
    theme: room.theme,
    level: room.level,
    mode: room.mode
  });
}

// ---------- andamento da partida ----------
// estados da sala: lobby -> question -> reveal -> question ... -> end

function nextQuestion(room) {
  room.current++;
  const question = room.questions[room.current];
  if (!question) {
    room.state = "end";
    io.to(room.code).emit("end", {
      board: scoreboard(room),
      teams: teamScores(room),
      theme: room.mode === "duplas" ? "Todos os temas" : themes.get(room.theme).tema,
      level: room.level,
      total: room.questions.length
    });
    return;
  }
  room.state = "question";
  room.startedAt = Date.now();
  for (const player of room.players.values()) Object.assign(player, { answered: false, gained: 0 });
  // a resposta certa fica só no servidor
  io.to(room.code).emit("question", {
    theme: question.tema,
    n: room.current + 1,
    total: room.questions.length,
    text: question.pergunta,
    opts: question.opcoes,
    time: SECONDS_PER_QUESTION,
    teams: teamScores(room)
  });
  room.timer = setTimeout(() => reveal(room), SECONDS_PER_QUESTION * 1000);
}

function reveal(room) {
  clearTimeout(room.timer);
  room.state = "reveal";
  // quem errou ou não respondeu perde a sequência
  for (const player of room.players.values()) if (!player.gained) player.streak = 0;
  io.to(room.code).emit("reveal", { correct: room.questions[room.current].certa, board: scoreboard(room), teams: teamScores(room) });
  room.timer = setTimeout(() => nextQuestion(room), REVEAL_MS);
}

// conta para a sala quem já respondeu, sem dizer qual opção marcou
function sendAnswered(room) {
  const players = [...room.players];
  const done = players.filter(([, player]) => player.answered).map(([id, { name, avatar }]) => ({ id, name, avatar }));
  io.to(room.code).emit("answered", { done, total: players.length });
}

function revealIfEveryoneAnswered(room) {
  const everyone = [...room.players.values()].every(player => player.answered);
  if (room.state === "question" && everyone) reveal(room);
}

// ---------- entrar e sair ----------

const currentRoom = socket => rooms.get(socket.data.code);

function leaveRoom(socket) {
  const room = currentRoom(socket);
  if (!room) return;
  room.players.delete(socket.id);
  socket.leave(room.code);
  socket.data.code = undefined;

  if (room.players.size === 0) { // sala vazia: apaga e para o cronômetro
    clearTimeout(room.timer);
    rooms.delete(room.code);
    return;
  }
  if (room.host === socket.id) room.host = room.players.keys().next().value;
  if (room.state === "lobby") return sendLobby(room);
  io.to(room.code).emit("host", room.host);
  if (room.state === "question") sendAnswered(room); // o total de jogadores mudou
  revealIfEveryoneAnswered(room); // quem saiu podia ser o único que faltava
}

// data é o que veio do navegador: { name, avatar }
function enterRoom(socket, room, data) {
  if (socket.data.code === room.code) return; // já está nesta sala
  leaveRoom(socket); // uma pessoa só fica em uma sala
  room.players.set(socket.id, {
    name: asText(data?.name).slice(0, 16) || "Jogador", avatar: asAvatar(data?.avatar),
    answered: false, ...freshStats()
  });
  socket.join(room.code);
  socket.data.code = room.code;
  sendLobby(room);
}

// ---------- eventos que chegam do navegador ----------

io.on("connection", socket => {
  // devolve a sala só se este jogador for o dono e ela estiver no estado pedido
  const myRoomAsHost = state => {
    const room = currentRoom(socket);
    return room && room.host === socket.id && room.state === state ? room : null;
  };

  socket.on("create", data => {
    const room = {
      code: newCode(), host: socket.id, players: new Map(), state: "lobby",
      theme: DEFAULT_THEME, level: DEFAULT_LEVEL, mode: "todos", pairing: 0, teamScore: null, questions: [], current: -1, timer: null
    };
    rooms.set(room.code, room);
    enterRoom(socket, room, data);
  });

  socket.on("join", data => {
    const room = rooms.get(asText(data?.code).toUpperCase());
    if (!room) return socket.emit("problem", "Sala não encontrada. Confira o código.");
    if (room.state !== "lobby") return socket.emit("problem", "Essa partida já começou.");
    enterRoom(socket, room, data);
  });

  socket.on("theme", id => {
    const room = myRoomAsHost("lobby");
    if (!room || !themes.has(id)) return;
    room.theme = id;
    sendLobby(room);
  });

  socket.on("level", level => {
    const room = myRoomAsHost("lobby");
    if (!room || !LEVELS.includes(level)) return;
    room.level = level;
    sendLobby(room);
  });

  socket.on("mode", mode => {
    const room = myRoomAsHost("lobby");
    if (!room || !MODES.includes(mode)) return;
    room.mode = mode;
    sendLobby(room);
  });

  // passa para a próxima formação de duplas
  socket.on("swapTeams", () => {
    const room = myRoomAsHost("lobby");
    if (!room || room.mode !== "duplas") return;
    room.pairing = (room.pairing + 1) % PAIRINGS.length;
    sendLobby(room);
  });

  socket.on("start", () => {
    const room = myRoomAsHost("lobby");
    if (!room) return;
    if (room.mode === "duplas" && room.players.size !== TEAM_PLAYERS) return;
    room.teamScore = { a: 0, b: 0 }; // fica na sala: quem sair não leva os pontos do time
    const teamGame = room.mode === "duplas";
    room.questions = teamGame
      ? mixThemes(room.level, QUESTIONS_TEAM_GAME)
      : themeQuestions(themes.get(room.theme), room.level).slice(0, QUESTIONS_PER_GAME);
    room.current = -1;
    for (const player of room.players.values()) Object.assign(player, freshStats());
    if (!teamGame) return nextQuestion(room);

    // no 2x2, primeiro apresenta o confronto
    room.state = "versus";
    io.to(room.code).emit("versus", { board: scoreboard(room), seconds: VERSUS_MS / 1000 });
    room.timer = setTimeout(() => nextQuestion(room), VERSUS_MS);
  });

  // o navegador avisa que a pessoa saiu da tela; conta no máximo uma vez por pergunta
  socket.on("away", () => {
    const room = currentRoom(socket);
    const player = room?.players.get(socket.id);
    if (!player || room.state !== "question") return;
    if (player.answered || player.leftAt === room.current) return; // já respondeu: não tem o que colar
    player.leftAt = room.current;
    player.exits++;
  });

  socket.on("answer", choice => {
    const room = currentRoom(socket);
    const player = room?.players.get(socket.id);
    if (!player || room.state !== "question" || player.answered) return;
    player.answered = true;
    if (choice === room.questions[room.current].certa) {
      const seconds = (Date.now() - room.startedAt) / 1000;
      const secondsLeft = Math.max(0, SECONDS_PER_QUESTION - seconds);
      player.gained = POINTS_CORRECT + Math.round(secondsLeft * POINTS_PER_SECOND_LEFT);
      player.score += player.gained;
      player.hits++;
      player.streak++;
      player.bestStreak = Math.max(player.bestStreak, player.streak);
      player.fastest = Math.min(player.fastest ?? seconds, seconds);
      if (room.mode === "duplas" && player.team) room.teamScore[player.team] += player.gained;
    }
    socket.emit("locked");
    sendAnswered(room);
    revealIfEveryoneAnswered(room);
  });

  socket.on("again", () => {
    const room = myRoomAsHost("end");
    if (!room) return;
    room.state = "lobby";
    sendLobby(room);
  });

  socket.on("disconnect", () => leaveRoom(socket));
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log("Quiz rodando na porta " + PORT));
