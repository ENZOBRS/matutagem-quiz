// Os bonecos que o jogador pode escolher. Desenhos feitos em SVG para o jogo.
// O servidor também lê este arquivo, para aceitar só avatares que existem.

// olhos e boca, iguais para quase todos (x e y são o meio do rosto)
const face = (x, y) => `
  <circle cx="${x - 6}" cy="${y}" r="2.8" fill="#1b1030"/><circle cx="${x + 6}" cy="${y}" r="2.8" fill="#1b1030"/>
  <circle cx="${x - 5}" cy="${y - 1}" r="1" fill="#fff"/><circle cx="${x + 7}" cy="${y - 1}" r="1" fill="#fff"/>
  <path d="M${x - 5} ${y + 6}q5 5 10 0" fill="none" stroke="#1b1030" stroke-width="2.2" stroke-linecap="round"/>`;

const AVATARES = {
  sol: {
    nome: "Sol", fundo: "#1f6fd1",
    desenho: `<path d="M32 6v10M32 48v10M6 32h10M48 32h10M14 14l7 7M43 43l7 7M50 14l-7 7M21 43l-7 7" stroke="#ffd23f" stroke-width="5" stroke-linecap="round"/>
      <circle cx="32" cy="32" r="17" fill="#ffd23f"/>${face(32, 29)}`
  },
  mandacaru: {
    nome: "Mandacaru", fundo: "#f2a105",
    desenho: `<path d="M16 26v9q0 6 9 6M48 20v12q0 6-9 6" fill="none" stroke="#146c43" stroke-width="8" stroke-linecap="round"/>
      <rect x="21" y="10" width="22" height="56" rx="11" fill="#1f9d5f"/>${face(32, 28)}
      <circle cx="32" cy="11" r="4" fill="#e63946"/>`
  },
  caju: {
    nome: "Caju", fundo: "#14807a",
    desenho: `<path d="M19 20q13-9 26 0q8 14 3 24q-6 8-16 8t-16-8q-5-10 3-24z" fill="#f4622e"/>
      <path d="M25 51q-2 10 8 10q9-1 6-10q-4 5-7 1q-3 3-7-1z" fill="#8a5a2b"/>
      <path d="M32 17q-1-9 8-11" fill="none" stroke="#4a7c2f" stroke-width="3.5" stroke-linecap="round"/>${face(32, 31)}`
  },
  vaqueiro: {
    nome: "Vaqueiro", fundo: "#c8442f",
    desenho: `<circle cx="32" cy="40" r="16" fill="#e0a878"/>${face(32, 38)}
      <path d="M5 30q4-22 27-22t27 22q-13-8-27-8t-27 8z" fill="#8a5a2b" stroke="#5e3a18" stroke-width="2"/>
      <path d="M32 11l2.5 5.5h-5z M20 17l2 4h-4z M44 17l2 4h-4z" fill="#ffd23f"/>`
  },
  galo: {
    nome: "Galo", fundo: "#6b2fb3",
    desenho: `<path d="M22 20q-4-13 6-9q2-10 9-2q11-3 6 11z" fill="#e63946"/>
      <ellipse cx="32" cy="38" rx="18" ry="20" fill="#fff"/>
      <circle cx="25" cy="32" r="3" fill="#1b1030"/><circle cx="39" cy="32" r="3" fill="#1b1030"/>
      <path d="M25 39h14l-7 10z" fill="#f7b500"/>
      <path d="M32 49q-7 9 0 10q7-1 0-10z" fill="#e63946"/>`
  },
  bode: {
    nome: "Bode", fundo: "#13804f",
    desenho: `<path d="M22 24q-16-4-10-18q2 10 14 10zM42 24q16-4 10-18q-2 10-14 10z" fill="#f4e6c1"/>
      <path d="M18 30q-12-2-13 8q9 3 16-2zM46 30q12-2 13 8q-9 3-16-2z" fill="#b9824f"/>
      <path d="M20 22q12-9 24 0q4 18-4 30q-8 6-16 0q-8-12-4-30z" fill="#d9a066"/>
      <path d="M28 53l4 10l4-10z" fill="#fff"/>${face(32, 33)}`
  },
  sanfona: {
    nome: "Sanfona", fundo: "#243bbf",
    desenho: `<rect x="6" y="14" width="12" height="38" rx="4" fill="#e63946"/><rect x="46" y="14" width="12" height="38" rx="4" fill="#e63946"/>
      <path d="M18 17l5 4l5-4l4 4l4-4l5 4l5-4v32l-5-4l-5 4l-4-4l-4 4l-5-4l-5 4z" fill="#ffe9b0"/>
      <circle cx="12" cy="22" r="2" fill="#fff"/><circle cx="12" cy="30" r="2" fill="#fff"/><circle cx="52" cy="22" r="2" fill="#fff"/><circle cx="52" cy="30" r="2" fill="#fff"/>
      ${face(32, 30)}`
  },
  frevo: {
    nome: "Frevo", fundo: "#d6246e",
    desenho: `<path d="M32 34v18q0 6 7 5" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>
      <path d="M5 37q1-29 27-29t27 29z" fill="#ffd23f"/>
      <path d="M32 8q-13 8-14 29h14z" fill="#2fbf71"/><path d="M32 8q13 8 14 29h13q-1-29-27-29z" fill="#1f6fd1"/>
      ${face(32, 24)}`
  }
};

// devolve o <svg> do boneco pronto para colocar na tela
const desenharAvatar = id => {
  const avatar = AVATARES[id] || AVATARES.sol;
  return `<svg viewBox="0 0 64 64" role="img" aria-label="${avatar.nome}"><circle cx="32" cy="32" r="32" fill="${avatar.fundo}"/>${avatar.desenho}</svg>`;
};

if (typeof module !== "undefined") module.exports = AVATARES;
