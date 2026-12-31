import { Chess } from 'https://cdn.jsdelivr.net/npm/chess.js@1.0.0/+esm';

const $ = (s) => document.querySelector(s);
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const TRAINING_GLYPH = {
  w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
  b: GLYPH
};
const DRAWS = ['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient'];
const REVIEW_GRADE_LABELS = ['Brilliant', 'Great', 'Best', 'Excellent', 'Good', 'Inaccuracy', 'Mistake', 'Blunder', 'Missed win'];
const MATERIAL_VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const ENGINE_URL = new URL('./stockfish/stockfish-19-lite-single.js', import.meta.url);
const TRAINING_ENGINE_MOVE_TIME_MS = 5000;
const TRAINING_ENGINE_TIMEOUT_MS = 15000;
const trainingMoveAnimations = new WeakMap();
let moves = [];
let ply = 0;
let reviewStartFen = START;
let currentGame = null;
let currentUser = null;
let chessPlayerProfile = null;
let chessPlayerStats = null;
let boardFlipped = false;
let liveChess = null;
let livePeer = null;
let liveConnection = null;
let liveColor = 'w';
let liveSelected = null;
let liveUsername = '';
let liveOpponentUsername = '';
let reviewMateWinner = null;
let reviewMateAnnounced = false;
let liveMateAnnounced = false;
let mateProfileRequest = 0;
let queenAnimationTimer;
let historyGames = [];
let historyUsername = '';
let showSigmaMatches = false;
let sigmaMatches = new Set();
const playerProfiles = new Map();
let stockfishWorker = null;
let stockfishReady = false;
let stockfishError = null;
let stockfishCurrent = null;
let stockfishQueued = null;
let stockfishStopRequested = false;
let stockfishRequestId = 0;
let reviewAdvantageState = null;
let liveAdvantageState = null;
let advantageTrackPlaying = false;
let advantageTrackRequest = 0;
let advantageTrackColor = null;
let reviewAnalysis = null;
let reviewAnalysisRunId = 0;
let trainingChess = null;
let trainingSelectedSquare = null;
let trainingUserColor = 'w';
let trainingStyle = null;
let trainingAdvantageState = null;
let trainingMateAnnounced = false;
let trainingWorker = null;
let trainingWorkerReady = false;
let trainingWorkerPending = null;
let trainingWorkerTimer;
let trainingAiThinking = false;
let trainingAiRequestId = 0;
let trainingAiTimer;
let trainingUserTurnStartedAt = 0;
let trainingAiThinkingStartedAt = 0;
let trainingPieceIds = new Map();
let trainingPieceCaptureCounts = new Map();
let trainingCaptureFirePieceId = null;
let trainingCaptureFireTimer;
let trainingPieceSequence = 0;
let homeProfileRequestId = 0;
let openAiAfterSearch = false;

const el = (tag, text = '', cls = '') => Object.assign(document.createElement(tag), { textContent: text, className: cls });

if (location.protocol === 'file:') {
  try {
    const audioSources = await import('./assets/audio-sources.js');
    $('#advantage-track').src = `data:audio/mpeg;base64,${audioSources.advantageTrack}`;
    $('#piece-move-sound').src = `data:audio/mpeg;base64,${audioSources.pieceMove}`;
  } catch (error) {
    console.error('Local audio data could not be loaded.', error);
  }
} else {
  $('#advantage-track').src = 'assets/fugu_vibes-chinatown-bass-beat-loop-654741.mp3';
  $('#piece-move-sound').src = 'assets/freesound_community-chess-pieces-60890.mp3';
}

function getQueenCaptureColors(history) {
  return new Set(history.filter((move) => move.captured === 'q').map((move) => move.color));
}

function getMaterialBalance(fen) {
  let balance = 0;
  for (const piece of fen.split(' ')[0]) {
    const value = MATERIAL_VALUES[piece.toLowerCase()];
    if (value) balance += piece === piece.toUpperCase() ? value : -value;
  }
  return balance;
}

function isMaterialComeback(move) {
  if (!move?.captured) return false;
  const moverSign = move.color === 'w' ? 1 : -1;
  return getMaterialBalance(move.before) * moverSign < 0
    && getMaterialBalance(move.after) * moverSign >= 0;
}

try {
  const savedMatches = JSON.parse(localStorage.getItem('cp-view-sigma-matches') || '[]');
  if (Array.isArray(savedMatches)) sigmaMatches = new Set(savedMatches.filter((key) => typeof key === 'string'));
} catch {
  $('#status').textContent = 'Saved Sigma matches could not be loaded in this browser.';
}

function show(id) {
  if (!$('#training-ai').hidden && id !== 'training-ai') {
    stopTrainingEngine();
    clearTrainingAdvantageEffects();
  }
  stopAdvantageTrack();
  document.querySelectorAll('section').forEach((s) => (s.hidden = s.id !== id));
  if (id === 'review') evaluateCurrentReviewPosition();
}
document.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => {
  unlockAudio();
  show(b.dataset.go);
}));
$('#open-play').onclick = () => show('play');
$('#close-profile').onclick = () => $('#opponent-profile').close();
$('#dismiss-mate').onclick = dismissCheckmateAnimation;
$('#play-style-ai-home').onclick = () => {
  unlockAudio();
  if (!$('#username').value.trim()) {
    $('#status').textContent = 'Enter your Chess.com username to build your AI.';
    $('#username').focus();
    return;
  }
  openAiAfterSearch = true;
  $('#search').requestSubmit();
};
$('#start-style-ai').onclick = () => {
  unlockAudio();
  launchTrainingAi();
};
$('#ai-new-game').onclick = () => {
  unlockAudio();
  startTrainingGame(trainingUserColor);
};
async function toggleTrainingFullscreen() {
  const layout = $('#ai-game-layout');
  try {
    if (document.fullscreenElement === layout) {
      await document.exitFullscreen();
    } else if (typeof layout.requestFullscreen === 'function') {
      await layout.requestFullscreen();
    } else {
      throw new Error('Full screen is not supported by this browser.');
    }
  } catch (error) {
    $('#ai-game-status').textContent = `Full screen unavailable: ${error.message}`;
  }
}
$('#ai-fullscreen-toggle').onclick = toggleTrainingFullscreen;
$('#ai-fullscreen-exit').onclick = toggleTrainingFullscreen;
document.addEventListener('fullscreenchange', () => {
  const isFullscreen = document.fullscreenElement === $('#ai-game-layout');
  const button = $('#ai-fullscreen-toggle');
  button.textContent = isFullscreen ? 'Exit full screen' : 'Full screen';
  button.setAttribute('aria-pressed', String(isFullscreen));
  $('#ai-fullscreen-exit').hidden = !isFullscreen;
});
document.querySelectorAll('[data-ai-color]').forEach((button) => {
  button.onclick = () => {
    unlockAudio();
    startTrainingGame(button.dataset.aiColor);
  };
});
$('#analyze-game').onclick = () => {
  if (reviewAnalysis?.status === 'running') cancelReviewAnalysis();
  else startReviewAnalysis();
};
$('#sigma-filter').onclick = () => {
  showSigmaMatches = !showSigmaMatches;
  renderHistory();
};
$('#username').addEventListener('input', updateHomeProfileDraft);
$('#username').addEventListener('blur', loadHomeProfilePreview);

async function getJson(url) {
  const res = await fetch(url);
  if (res.status === 404) throw new Error('Username not found. Check the spelling.');
  if (!res.ok) throw new Error('Chess.com did not respond. Try again in a minute.');
  return res.json();
}

function getChessProfile(username) {
  const key = username.toLowerCase();
  if (!playerProfiles.has(key)) {
    const request = getJson(`https://api.chess.com/pub/player/${encodeURIComponent(username)}`)
      .catch((error) => {
        playerProfiles.delete(key);
        throw error;
      });
    playerProfiles.set(key, request);
  }
  return playerProfiles.get(key);
}

function renderHomeProfile(profile, stats, username) {
  const displayName = profile?.name || profile?.username || username || 'Your Chess.com profile';
  const avatar = $('#home-profile-avatar');
  avatar.style.backgroundImage = profile?.avatar ? `url("${profile.avatar}")` : '';
  avatar.textContent = profile?.avatar ? '' : displayName[0].toUpperCase();
  $('#home-profile-name').textContent = displayName;
  $('#home-profile-meta').textContent = profile
    ? `${profile.title ? `${profile.title} · ` : ''}@${profile.username || username} · Chess.com`
    : username
      ? `@${username} · Chess.com player`
      : 'Enter a username to preview your profile.';

  const ratings = [
    ['RAPID', stats?.chess_rapid?.last?.rating],
    ['BLITZ', stats?.chess_blitz?.last?.rating],
    ['BULLET', stats?.chess_bullet?.last?.rating]
  ];
  const rating = ratings.find(([, value]) => value);
  $('#home-profile-rating').textContent = rating ? `${rating[0]} ${rating[1]}` : 'CHESS.COM';
}

function updateHomeProfileDraft() {
  homeProfileRequestId++;
  const username = $('#username').value.trim();
  renderHomeProfile(null, null, username);
}

async function loadHomeProfilePreview() {
  const username = $('#username').value.trim().toLowerCase();
  if (!username) return;
  const request = ++homeProfileRequestId;
  $('#home-profile-meta').textContent = 'Loading Chess.com profile…';
  try {
    const profile = await getChessProfile(username);
    if (request !== homeProfileRequestId || $('#username').value.trim().toLowerCase() !== username) return;
    renderHomeProfile(profile, null, username);
  } catch (error) {
    if (request !== homeProfileRequestId) return;
    renderHomeProfile(null, null, username);
    $('#home-profile-meta').textContent = `Profile preview unavailable: ${error.message}`;
  }
}

function setEngineDisplay(source, evaluation, status) {
  const prefix = source === 'review' ? 'review' : 'live';
  $(`#${prefix}-evaluation`).textContent = evaluation;
  $(`#${prefix}-evaluation-status`).textContent = status;
}

function stopAdvantageTrack() {
  advantageTrackRequest++;
  const shouldStop = advantageTrackPlaying || !$('#advantage-track').paused;
  advantageTrackPlaying = false;
  advantageTrackColor = null;
  const track = $('#advantage-track');
  if (!shouldStop) return;
  track.pause();
  if (track.readyState > 0) track.currentTime = 0;
}

function syncAdvantageTrack(shouldStart, currentLeaderColor, source) {
  const track = $('#advantage-track');
  const maintainingLead = advantageTrackColor && advantageTrackColor === currentLeaderColor;
  if (advantageTrackColor && !maintainingLead) {
    stopAdvantageTrack();
  }
  if (!maintainingLead && !shouldStart) return;
  if (advantageTrackPlaying && !track.paused) return;

  const request = ++advantageTrackRequest;
  advantageTrackColor = currentLeaderColor;
  advantageTrackPlaying = true;
  track.volume = 0.45;
  track.play().catch((error) => {
    if (request !== advantageTrackRequest) return;
    advantageTrackPlaying = false;
    advantageTrackColor = null;
    if (source === 'training') {
      $('#ai-game-status').textContent = `Advantage music could not play (${error.name}): ${error.message}`;
      return;
    }
    const prefix = source === 'review' ? 'review' : 'live';
    const evaluation = $(`#${prefix}-evaluation`).textContent;
    setEngineDisplay(source, evaluation, `Advantage music could not play (${error.name}): ${error.message}`);
  });
}

function countNonKingPieces(fen, color) {
  let count = 0;
  for (const piece of fen.split(' ')[0]) {
    if (/[pnbrq]/i.test(piece) && (piece === piece.toUpperCase() ? 'w' : 'b') === color) count++;
  }
  return count;
}

function clearAdvantageEffects(source) {
  const board = source === 'review' ? $('#board') : $('#play-board');
  if (source === 'review') reviewAdvantageState = null;
  else liveAdvantageState = null;
  board.classList.remove('critical-lead', 'lead-fire-white', 'lead-fire-black');
  board.querySelectorAll('.on-fire, .critical-square').forEach((square) => {
    square.classList.remove('on-fire', 'critical-square');
  });
}

function requestEngineEvaluation(fen, context) {
  const request = { ...context, kind: 'interactive', fen, id: ++stockfishRequestId };
  setEngineDisplay(request.source, '…', 'Analyzing position with Stockfish…');
  stockfishQueued = request;

  if (stockfishError) {
    setEngineDisplay(request.source, 'Unavailable', stockfishError);
    return;
  }
  if (!stockfishWorker) startStockfish();
  if (stockfishReady) {
    if (stockfishCurrent && stockfishCurrent.kind !== 'review-analysis') {
      if (!stockfishStopRequested) {
        stockfishStopRequested = true;
        stockfishWorker.postMessage('stop');
      }
    } else {
      startQueuedAnalysis();
    }
  }
}

function startStockfish() {
  try {
    stockfishWorker = new Worker(ENGINE_URL, { name: 'cp-view-stockfish' });
    stockfishWorker.onmessage = (event) => handleStockfishMessage(String(event.data));
    stockfishWorker.onerror = () => failStockfish('Stockfish failed to load. Check the local stockfish assets.');
    stockfishWorker.postMessage('uci');
  } catch (error) {
    failStockfish(`Stockfish could not start: ${error.message}`);
  }
}

function failStockfish(message) {
  stopAdvantageTrack();
  stockfishError = message;
  stockfishWorker?.terminate();
  stockfishWorker = null;
  stockfishReady = false;
  stockfishCurrent = null;
  stockfishQueued = null;
  stockfishStopRequested = false;
  setEngineDisplay('review', 'Unavailable', message);
  setEngineDisplay('live', 'Unavailable', message);
  clearAdvantageEffects('review');
  clearAdvantageEffects('live');
  if (reviewAnalysis?.status === 'running') {
    reviewAnalysis.status = 'error';
    $('#review-analysis-status').textContent = message;
    $('#analyze-game').textContent = 'Analyze again';
  }
}

function parseStockfishScore(line, request) {
  const score = line.match(/\bscore (cp|mate) (-?\d+)/);
  if (!score) return null;
  const depth = Number(line.match(/\bdepth (\d+)/)?.[1] || 0);
  const sideToMoveSign = request.fen.split(' ')[1] === 'b' ? -1 : 1;
  if (score[1] === 'mate') {
    const mateDistance = Number(score[2]);
    const mateSign = mateDistance === 0 ? -1 : Math.sign(mateDistance);
    return {
      pawns: mateSign * sideToMoveSign * 100,
      mate: mateDistance * sideToMoveSign,
      depth
    };
  }
  return { pawns: Number(score[2]) / 100 * sideToMoveSign, mate: null, depth };
}

function handleStockfishMessage(line) {
  if (line === 'uciok') {
    stockfishWorker.postMessage('setoption name Threads value 1');
    stockfishWorker.postMessage('isready');
    return;
  }
  if (line === 'readyok') {
    stockfishReady = true;
    startQueuedAnalysis();
    return;
  }
  if (line.startsWith('info ') && stockfishCurrent) {
    const score = parseStockfishScore(line, stockfishCurrent);
    if (score) stockfishCurrent.score = score;
    return;
  }
  if (line.startsWith('bestmove ') && stockfishCurrent) {
    const completed = stockfishCurrent;
    stockfishCurrent = null;
    stockfishStopRequested = false;
    if (completed.kind === 'review-analysis') finishReviewAnalysisPosition(completed);
    else if (completed.id === stockfishRequestId && completed.score) finishEngineEvaluation(completed);
    startQueuedAnalysis();
  }
}

function startQueuedAnalysis() {
  if (!stockfishReady || stockfishCurrent) return;
  let request = stockfishQueued;
  stockfishQueued = null;
  if (!request && reviewAnalysis?.status === 'running'
    && reviewAnalysis.nextPosition < reviewAnalysis.positions.length) {
    const positionIndex = reviewAnalysis.nextPosition++;
    request = {
      kind: 'review-analysis',
      source: 'review',
      analysisId: reviewAnalysis.id,
      positionIndex,
      fen: reviewAnalysis.positions[positionIndex]
    };
  }
  if (!request) return;
  stockfishCurrent = request;
  stockfishWorker.postMessage(`position fen ${request.fen}`);
  stockfishWorker.postMessage('go depth 12');
}

function startReviewAnalysis() {
  if (!currentGame) return;
  const positions = [reviewStartFen, ...moves.map((move) => move.after)];
  reviewAnalysis = {
    id: ++reviewAnalysisRunId,
    status: 'running',
    positions,
    evaluations: [],
    grades: Array(moves.length),
    nextPosition: 0
  };
  $('#analyze-game').textContent = 'Cancel analysis';
  $('#review-analysis-status').textContent = `Analyzing 0/${moves.length} moves with Stockfish…`;
  updateReviewAnalysisSummary(reviewAnalysis);
  renderMoves();

  if (stockfishError) {
    reviewAnalysis.status = 'error';
    $('#review-analysis-status').textContent = stockfishError;
    $('#analyze-game').textContent = 'Analyze again';
    return;
  }
  if (!stockfishWorker) startStockfish();
  startQueuedAnalysis();
}

function cancelReviewAnalysis() {
  if (reviewAnalysis?.status !== 'running') return;
  reviewAnalysis.status = 'cancelled';
  $('#analyze-game').textContent = 'Analyze game';
  $('#review-analysis-status').textContent = 'Analysis canceled.';
}

function finishReviewAnalysisPosition(request) {
  const analysis = reviewAnalysis;
  if (!analysis || analysis.id !== request.analysisId || analysis.status !== 'running') return;

  analysis.evaluations[request.positionIndex] = request.score ?? null;
  if (request.positionIndex > 0) {
    const moveIndex = request.positionIndex - 1;
    analysis.grades[moveIndex] = classifyReviewMove(
      moves[moveIndex],
      analysis.evaluations[moveIndex],
      analysis.evaluations[request.positionIndex],
      moves[moveIndex + 1]
    );
    renderMoves();
    updateReviewMoveComment();
  }

  const analyzedMoves = Math.min(request.positionIndex, moves.length);
  $('#review-analysis-status').textContent = `Analyzing ${analyzedMoves}/${moves.length} moves with Stockfish…`;
  updateReviewAnalysisSummary(analysis);

  if (request.positionIndex === analysis.positions.length - 1) {
    analysis.status = 'complete';
    $('#analyze-game').textContent = 'Analyze again';
    $('#review-analysis-status').textContent = moves.length
      ? `Analysis complete · ${analysis.grades.filter(Boolean).length}/${moves.length} moves classified.`
      : 'This game has no moves to analyze.';
  }
}

function classifyReviewMove(move, before, after, opponentReply) {
  if (!before || !after) return { label: 'Unrated', loss: null, delta: null };
  const moverSign = move.color === 'w' ? 1 : -1;
  const moverBefore = moverSign * before.pawns;
  const moverAfter = moverSign * after.pawns;
  const delta = moverAfter - moverBefore;
  const loss = Math.max(0, -delta);
  const grade = (label) => ({ label, loss, delta });

  if (moverBefore >= 99 && moverAfter < 99) return grade('Missed win');

  const pieceValues = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
  const immediateSacrifice = opponentReply?.to === move.to && opponentReply.captured;
  const materialSacrifice = immediateSacrifice
    && pieceValues[move.piece] - pieceValues[move.captured || 'p'] >= 2;
  if (materialSacrifice && loss <= 0.15 && moverAfter >= 0.3) {
    return grade('Brilliant');
  }
  if (loss <= 0.05) return grade('Great');
  if (loss <= 0.15) return grade('Best');
  if (loss <= 0.3) return grade('Excellent');
  if (loss <= 0.6) return grade('Good');
  if (loss <= 1) return grade('Inaccuracy');
  if (loss <= 2) return grade('Mistake');
  return grade('Blunder');
}

function updateReviewAnalysisSummary(analysis) {
  const counts = new Map(REVIEW_GRADE_LABELS.map((label) => [label, { w: 0, b: 0 }]));
  analysis.grades.forEach((grade, index) => {
    if (!grade || !counts.has(grade.label)) return;
    counts.get(grade.label)[moves[index].color]++;
  });
  $('#review-analysis-summary').textContent = [...counts]
    .filter(([, sides]) => sides.w || sides.b)
    .map(([label, sides]) => `${label}: ${sides.w + sides.b}`)
    .join(' · ');
  $('#move-quality-body').replaceChildren(...REVIEW_GRADE_LABELS.map((label) => {
    const row = el('tr');
    const name = el('td', '', 'quality-name');
    const dot = el('span', '', `quality-dot grade-${label.toLowerCase().replace(/\s+/g, '-')}`);
    name.append(dot, el('span', label));
    row.append(name, el('td', String(counts.get(label).w)), el('td', String(counts.get(label).b)));
    return row;
  }));
}

function finishEngineEvaluation(request) {
  const { pawns, mate, depth } = request.score;
  const value = mate === null
    ? `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`
    : `${pawns > 0 ? '+' : '-'}M${Math.abs(mate)}`;
  const leader = pawns > 0 ? 'White' : pawns < 0 ? 'Black' : null;
  const margin = Math.abs(pawns);
  const advantageColor = pawns > 0 ? 'w' : pawns < 0 ? 'b' : null;
  const hasEnoughPieces = advantageColor && countNonKingPieces(request.fen, advantageColor) > 4;
  const description = margin >= 10
    ? `${leader} critical lead · ${leader}'s pieces burning · depth ${depth}`
    : margin > 4
      ? `${leader} lead · fire on their moves · depth ${depth}`
      : leader
        ? `${leader} advantage · depth ${depth}`
        : `Balanced position · depth ${depth}`;
  setEngineDisplay(request.source, value, description);

  syncAdvantageTrack(margin >= 15 && Boolean(hasEnoughPieces), advantageColor, request.source);
  const state = {
    leaderColor: Math.abs(pawns) > 4 ? advantageColor : null,
    critical: Math.abs(pawns) >= 10,
    moveColor: request.moveColor,
    moveTo: request.moveTo
  };
  if (request.source === 'review') reviewAdvantageState = state;
  else liveAdvantageState = state;
  applyAdvantageEffects(request.source === 'review' ? $('#board') : $('#play-board'), state, true);
}

function applyAdvantageEffects(board, state, playSounds = false) {
  board.classList.remove('critical-lead', 'lead-fire-white', 'lead-fire-black');
  board.querySelectorAll('.on-fire, .critical-square').forEach((square) => {
    square.classList.remove('on-fire', 'critical-square');
  });
  if (!state?.leaderColor) return;

  const leaderMoved = state.moveColor === state.leaderColor && state.moveTo;
  board.classList.add(state.leaderColor === 'w' ? 'lead-fire-white' : 'lead-fire-black');
  if (state.critical) {
    board.classList.add('critical-lead');
    board.querySelectorAll('[data-square]').forEach((square) => {
      if (square.firstElementChild?.classList.contains(state.leaderColor)) square.classList.add('on-fire');
    });
    if (leaderMoved) {
      board.querySelector(`[data-square="${state.moveTo}"]`)?.classList.add('critical-square');
    }
    if (playSounds && leaderMoved) playDemolishSound();
  } else if (leaderMoved) {
    board.querySelector(`[data-square="${state.moveTo}"]`)?.classList.add('on-fire');
  }
  if (playSounds && leaderMoved) playLeaderRoar();
}

function evaluateCurrentReviewPosition() {
  if (!currentGame) return;
  const last = moves[ply - 1];
  const fen = last ? last.after : reviewStartFen;
  requestEngineEvaluation(fen, {
    source: 'review',
    moveColor: last?.color ?? null,
    moveTo: last?.to ?? null
  });
}

function evaluateLivePosition(move = null) {
  if (!liveChess) return;
  requestEngineEvaluation(liveChess.fen(), {
    source: 'live',
    moveColor: move?.color ?? null,
    moveTo: move?.to ?? null
  });
}

$('#search').onsubmit = async (e) => {
  e.preventDefault();
  const name = $('#username').value.trim().toLowerCase();
  const shouldStartAi = openAiAfterSearch;
  openAiAfterSearch = false;
  liveUsername = name;
  const button = e.target.querySelector('button');
  const aiButton = $('#play-style-ai-home');
  button.disabled = true;
  aiButton.disabled = true;
  $('#status').textContent = 'Loading games…';
  try {
    const [profile, stats, { archives }] = await Promise.all([
      getChessProfile(name).catch(() => null),
      getJson(`https://api.chess.com/pub/player/${encodeURIComponent(name)}/stats`).catch(() => null),
      getJson(`https://api.chess.com/pub/player/${encodeURIComponent(name)}/games/archives`)
    ]);
    if (!archives.length) throw new Error('This player has no games yet.');
    const { games } = await getJson(archives.at(-1));
    const recent = games.filter((g) => g.rules === 'chess' && g.pgn).slice(-20).reverse();
    if (!recent.length) throw new Error('No standard chess games in the latest month.');
    renderProfile(profile, stats, name);
    renderList(recent, name);
    $('#status').textContent = '';
    if (shouldStartAi) launchTrainingAi();
    else show('games');
  } catch (err) {
    $('#status').textContent = err.message;
  } finally {
    button.disabled = false;
    aiButton.disabled = false;
  }
};

function renderProfile(profile, stats, name) {
  homeProfileRequestId++;
  chessPlayerProfile = profile;
  chessPlayerStats = stats;
  const displayName = profile?.name || profile?.username || name;
  renderHomeProfile(profile, stats, name);
  $('#profile-name').textContent = displayName;
  $('#profile-meta').textContent = profile?.title
    ? `${profile.title} · Chess.com player`
    : 'Chess.com player';
  $('#history-count').textContent = `${stats ? 'Recent games' : 'Latest games'}`;

  const avatar = $('#profile-avatar');
  avatar.style.backgroundImage = profile?.avatar ? `url("${profile.avatar}")` : '';
  avatar.textContent = profile?.avatar ? '' : displayName[0].toUpperCase();

  const modes = [
    ['Bullet', stats?.chess_bullet?.last?.rating],
    ['Blitz', stats?.chess_blitz?.last?.rating],
    ['Rapid', stats?.chess_rapid?.last?.rating]
  ];
  const rated = modes.filter(([, rating]) => rating);
  $('#profile-ratings').replaceChildren(...(rated.length ? rated.map(([label, rating]) => {
    const item = el('div', '', 'rating-item');
    item.append(el('span', label, 'rating-label'), el('strong', String(rating)));
    return item;
  }) : [el('div', 'No rated games', 'rating-item rating-label')]));
}

async function openOpponentProfile(username) {
  $('#opponent-name').textContent = username;
  $('#opponent-meta').textContent = 'Loading profile…';
  $('#opponent-avatar').textContent = username[0].toUpperCase();
  $('#opponent-avatar').style.backgroundImage = '';
  $('#opponent-ratings').replaceChildren();
  $('#opponent-profile').showModal();

  try {
    const [profile, stats] = await Promise.all([
      getChessProfile(username).catch(() => null),
      getJson(`https://api.chess.com/pub/player/${encodeURIComponent(username)}/stats`).catch(() => null)
    ]);
    $('#opponent-name').textContent = profile?.name || profile?.username || username;
    $('#opponent-meta').textContent = profile?.title ? `${profile.title} · Chess.com player` : 'Chess.com player';
    if (profile?.avatar) {
      $('#opponent-avatar').textContent = '';
      $('#opponent-avatar').style.backgroundImage = `url("${profile.avatar}")`;
    }

    const modes = [
      ['Bullet', stats?.chess_bullet?.last?.rating],
      ['Blitz', stats?.chess_blitz?.last?.rating],
      ['Rapid', stats?.chess_rapid?.last?.rating]
    ].filter(([, rating]) => rating);
    $('#opponent-ratings').replaceChildren(...modes.map(([label, rating]) => {
      const item = el('div', '', 'rating-item');
      item.append(el('span', label, 'rating-label'), el('strong', String(rating)));
      return item;
    }));
  } catch {
    $('#opponent-meta').textContent = 'Profile details unavailable';
  }
}

function renderList(games, name) {
  const tally = { Won: 0, Draw: 0, Lost: 0 };
  historyGames = games;
  historyUsername = name;
  showSigmaMatches = false;
  games.forEach((game) => {
    const white = game.white.username.toLowerCase() === name;
    const me = white ? game.white : game.black;
    const result = me.result === 'win' ? 'Won' : DRAWS.includes(me.result) ? 'Draw' : 'Lost';
    tally[result]++;
  });
  $('#tally').replaceChildren(...Object.entries(tally).map(([label, n]) => {
    const box = el('div', label, `card ${label}`);
    box.append(el('strong', String(n)));
    return box;
  }));
  renderHistory();
}

function gameKey(game) {
  return game.url || `${game.end_time}:${game.white.username.toLowerCase()}:${game.black.username.toLowerCase()}:${game.time_class}`;
}

function saveSigmaMatches() {
  try {
    localStorage.setItem('cp-view-sigma-matches', JSON.stringify([...sigmaMatches]));
    return true;
  } catch {
    return false;
  }
}

function renderHistory() {
  const visibleGames = showSigmaMatches
    ? historyGames.filter((game) => sigmaMatches.has(gameKey(game)))
    : historyGames;
  $('#history-count').textContent = showSigmaMatches
    ? `${visibleGames.length} Sigma matches`
    : `${historyGames.length} recent games`;
  $('#sigma-count').textContent = String(historyGames.filter((game) => sigmaMatches.has(gameKey(game))).length);
  $('#sigma-filter').classList.toggle('active', showSigmaMatches);
  $('#sigma-filter').setAttribute('aria-pressed', String(showSigmaMatches));

  const rows = visibleGames.map((game) => {
    const white = game.white.username.toLowerCase() === historyUsername;
    const me = white ? game.white : game.black;
    const opponent = white ? game.black : game.white;
    const result = me.result === 'win' ? 'Won' : DRAWS.includes(me.result) ? 'Draw' : 'Lost';
    const row = el('article', '', `game ${result}`);
    const open = el('button', '', 'game-open');
    const who = el('span', '', 'who');
    const avatar = el('span', opponent.username[0].toUpperCase(), 'avatar');
    const names = el('span');
    names.append(el('b', opponent.username), el('small', `You played ${white ? 'White' : 'Black'} · Opponent ${opponent.rating}`, 'muted'));
    who.append(avatar, names);
    loadHistoryAvatar(opponent.username, avatar);

    const date = new Date(game.end_time * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    open.append(who, el('span', game.time_class, `chip ${game.time_class}`), el('span', date, 'muted game-date'), el('span', result, 'badge'));
    open.onclick = () => openGame(game, historyUsername);

    const profile = el('button', '↗', 'profile-open');
    profile.type = 'button';
    profile.setAttribute('aria-label', `View ${opponent.username}'s profile`);
    profile.title = `View ${opponent.username}'s profile`;
    profile.onclick = () => openOpponentProfile(opponent.username);

    const key = gameKey(game);
    const saved = sigmaMatches.has(key);
    const save = el('button', saved ? '★' : '☆', `sigma-toggle${saved ? ' saved' : ''}`);
    save.type = 'button';
    save.setAttribute('aria-label', `${saved ? 'Remove from' : 'Add to'} Sigma matches`);
    save.setAttribute('aria-pressed', String(saved));
    save.title = `${saved ? 'Remove from' : 'Save to'} Sigma matches`;
    save.onclick = () => {
      if (saved) sigmaMatches.delete(key);
      else sigmaMatches.add(key);
      const persisted = saveSigmaMatches();
      renderHistory();
      if (!persisted) $('#history-count').textContent = 'Sigma match saved for this session only.';
    };
    row.append(open, profile, save);
    return row;
  });
  if (!rows.length) {
    rows.push(el('p', showSigmaMatches ? 'No Sigma matches yet. Save a game with the star to add it here.' : 'No games found.', 'empty-history'));
  }
  $('#list').replaceChildren(...rows);
}

function trainingBookKey(fen) {
  return fen.split(' ').slice(0, 2).join(' ');
}

function getArchivedPlayerMoveTimes(game, moves, playerColor) {
  const pgn = String(game.pgn || '');
  const timeControlText = pgn.match(/\[TimeControl\s+"([^"]+)"\]/i)?.[1] || game.time_control || '';
  const timeControl = String(timeControlText).match(/^(\d+)(?:\+(\d+(?:\.\d+)?))?$/);
  const clocks = [...pgn.matchAll(/\[%clk\s+(\d+):(\d{2}):(\d{2}(?:\.\d+)?)\]/gi)];
  if (!timeControl || clocks.length < moves.length) return [];

  const increment = Number(timeControl[2] || 0);
  let previousClock = Number(timeControl[1]);
  const samples = [];
  moves.forEach((move, index) => {
    if (move.color !== playerColor) return;
    const clock = clocks[index];
    if (!clock) return;
    const currentClock = Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]);
    const elapsed = previousClock + increment - currentClock;
    previousClock = currentClock;
    if (elapsed >= 0.2 && elapsed <= 180) samples.push(elapsed * 1000);
  });
  return samples;
}

function buildTrainingStyle(games, username) {
  const book = new Map();
  const firstMoves = new Map();
  const playerMoveTimes = [];
  const fallbackMoveTimes = [];
  const paceByTimeClass = { bullet: 1400, blitz: 2800, rapid: 6000, daily: 12000 };
  let gamesAnalyzed = 0;
  let playerMoveCount = 0;
  let captureCount = 0;
  let checkCount = 0;
  let castledGames = 0;
  let ratingTotal = 0;
  let ratedGames = 0;
  let accuracyTotal = 0;
  let accuracyGames = 0;

  for (const game of games) {
    const whiteName = game.white?.username?.toLowerCase();
    const blackName = game.black?.username?.toLowerCase();
    const playerColor = whiteName === username ? 'w' : blackName === username ? 'b' : null;
    if (!playerColor || !game.pgn) continue;

    try {
      const chess = new Chess();
      chess.loadPgn(game.pgn);
      const history = chess.history({ verbose: true });
      const playerMoves = history.filter((move) => move.color === playerColor);
      if (!playerMoves.length) continue;
      const archivedMoveTimes = getArchivedPlayerMoveTimes(game, history, playerColor);
      if (archivedMoveTimes.length) playerMoveTimes.push(...archivedMoveTimes);
      else fallbackMoveTimes.push(paceByTimeClass[game.time_class] || 3500);

      gamesAnalyzed++;
      let castled = false;
      const player = playerColor === 'w' ? game.white : game.black;
      const rating = Number(player.rating);
      if (Number.isFinite(rating) && rating > 0) {
        ratingTotal += rating;
        ratedGames++;
      }
      const accuracy = Number(game.accuracies?.[playerColor === 'w' ? 'white' : 'black']);
      if (Number.isFinite(accuracy) && accuracy >= 0 && accuracy <= 100) {
        accuracyTotal += accuracy;
        accuracyGames++;
      }

      for (const move of playerMoves) {
        playerMoveCount++;
        if (move.captured) captureCount++;
        if (/[+#]$/.test(move.san)) checkCount++;
        if (move.flags.includes('k') || move.flags.includes('q')) castled = true;

        const key = trainingBookKey(move.before);
        let position = book.get(key);
        if (!position) {
          position = { total: 0, moves: new Map() };
          book.set(key, position);
        }
        position.total++;
        const moveKey = `${move.from}${move.to}${move.promotion || ''}`;
        const recorded = position.moves.get(moveKey) || {
          from: move.from,
          to: move.to,
          promotion: move.promotion,
          count: 0
        };
        recorded.count++;
        position.moves.set(moveKey, recorded);
      }

      const firstMove = playerMoves[0].san;
      firstMoves.set(firstMove, (firstMoves.get(firstMove) || 0) + 1);
      if (castled) castledGames++;
    } catch (error) {
      console.warn(`Could not read a Chess.com game for ${username}.`, error);
    }
  }

  if (!gamesAnalyzed || !playerMoveCount) return null;
  const averageRating = ratedGames ? ratingTotal / ratedGames : null;
  const skillLevel = averageRating === null
    ? 8
    : Math.max(1, Math.min(20, Math.round((averageRating - 400) / 80)));
  const captureRate = captureCount / playerMoveCount;
  const checkRate = checkCount / playerMoveCount;
  const averageMoveTimeMs = playerMoveTimes.length
    ? playerMoveTimes.reduce((total, time) => total + time, 0) / playerMoveTimes.length
    : fallbackMoveTimes.length
      ? fallbackMoveTimes.reduce((total, time) => total + time, 0) / fallbackMoveTimes.length
      : 3500;
  const styleTitle = captureRate >= 0.28 || checkRate >= 0.13
    ? 'Tactical and active'
    : captureRate < 0.16 && checkRate < 0.07
      ? 'Patient and positional'
      : 'Balanced and adaptable';

  return {
    book,
    gamesAnalyzed,
    playerMoveCount,
    captureRate,
    checkRate,
    castleRate: castledGames / gamesAnalyzed,
    averageMoves: playerMoveCount / gamesAnalyzed,
    averageRating,
    averageAccuracy: accuracyGames ? accuracyTotal / accuracyGames : null,
    averageMoveTimeMs,
    skillLevel,
    firstMove: [...firstMoves.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || 'Not enough data',
    styleTitle
  };
}

function renderTrainingStyle(profile) {
  $('#ai-style-source').textContent =
    `Built from ${profile.gamesAnalyzed} recent Chess.com games and ${profile.playerMoveCount} of your moves.`;
  $('#ai-style-title').textContent = profile.styleTitle;
  $('#ai-style-description').textContent =
    'This is a pattern summary, not a claim about private thoughts. Your AI reuses your recorded moves when the board layout and side to move match, then uses Stockfish for positions it has not seen.';

  const insights = [
    ['Most common first move', profile.firstMove],
    ['Captures', `${Math.round(profile.captureRate * 100)}% of your moves`],
    ['Checks', `${Math.round(profile.checkRate * 100)}% of your moves`],
    ['Castled', `${Math.round(profile.castleRate * 100)}% of sampled games`],
    ['Average game length', `${Math.round(profile.averageMoves)} of your moves`],
    ['Estimated move pace', `~${(profile.averageMoveTimeMs / 1000).toFixed(1)} sec per move`],
    ['Chess.com accuracy', profile.averageAccuracy === null ? 'Not available' : `${profile.averageAccuracy.toFixed(1)}%`],
    ['AI strength', `Stockfish skill ${profile.skillLevel}/20`]
  ];
  $('#ai-style-insights').replaceChildren(...insights.map(([label, value]) => {
    const item = el('div', '', 'ai-style-insight');
    item.append(el('span', label), el('strong', value));
    return item;
  }));
  $('#ai-engine-description').textContent =
    `Your AI first checks ${profile.gamesAnalyzed} archived games for the same board layout and side to move, then reuses a recorded move when it is legal. If no recorded move fits, Stockfish chooses at skill ${profile.skillLevel}/20. It adapts its reply pace to your archived games and live move times${profile.averageRating ? ` (average game rating: ${Math.round(profile.averageRating)})` : ''}.`;
}

function launchTrainingAi() {
  const profile = buildTrainingStyle(historyGames, historyUsername);
  if (!profile) {
    $('#history-count').textContent = 'No readable standard chess games were found to build your AI.';
    return;
  }
  trainingStyle = profile;
  trainingUserColor = 'w';
  renderTrainingStyle(profile);
  show('training-ai');
  startTrainingGame('w');
}

function stopTrainingEngine() {
  trainingAiRequestId++;
  clearTimeout(trainingAiTimer);
  clearTimeout(trainingWorkerTimer);
  trainingAiThinking = false;
  trainingUserTurnStartedAt = 0;
  trainingAiThinkingStartedAt = 0;
  trainingWorkerPending = null;
  trainingWorker?.terminate();
  trainingWorker = null;
  trainingWorkerReady = false;
}

function renderTrainingPlayerProfiles() {
  const displayName = chessPlayerProfile?.name || chessPlayerProfile?.username || historyUsername || 'You';
  const avatarUrl = chessPlayerProfile?.avatar;
  const rating = [
    ['RAPID', chessPlayerStats?.chess_rapid?.last?.rating],
    ['BLITZ', chessPlayerStats?.chess_blitz?.last?.rating],
    ['BULLET', chessPlayerStats?.chess_bullet?.last?.rating]
  ].find(([, value]) => value);
  const humanColor = trainingUserColor;
  const aiColor = humanColor === 'w' ? 'b' : 'w';
  const humanSide = humanColor === 'w' ? 'White' : 'Black';
  const aiSide = aiColor === 'w' ? 'White' : 'Black';

  $('#ai-human-name').textContent = displayName;
  $('#ai-human-side').textContent = `${humanSide}${rating ? ` · ${rating[0]} ${rating[1]}` : ' · Your side'}`;
  $('#ai-opponent-name').textContent = `${displayName} · dark mirror`;
  $('#ai-opponent-side').textContent = `${aiSide} · copied from your recent games`;
  $('#ai-comment-speaker').textContent = `${displayName} AI`;
  $('#ai-human-king').textContent = humanColor === 'w' ? '♔' : '♚';
  $('#ai-opponent-king').textContent = aiColor === 'w' ? '♔' : '♚';
  $('#ai-human-king').setAttribute('aria-label', `${humanSide} king`);
  $('#ai-opponent-king').setAttribute('aria-label', `${aiSide} king`);

  for (const selector of ['#ai-human-avatar', '#ai-opponent-avatar']) {
    const avatar = $(selector);
    avatar.style.backgroundImage = avatarUrl ? `url("${avatarUrl}")` : '';
    avatar.textContent = avatarUrl ? '' : displayName[0].toUpperCase();
  }
}

function renderTrainingCapturedPieces(history) {
  const capturedByColor = { w: [], b: [] };
  history.forEach((move) => {
    if (!move.captured) return;
    capturedByColor[move.color].push({
      type: move.captured,
      color: move.color === 'w' ? 'b' : 'w'
    });
  });
  const pieceNames = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  const trays = [
    { color: trainingUserColor, selector: '#ai-human-captures', name: $('#ai-human-name').textContent },
    {
      color: trainingUserColor === 'w' ? 'b' : 'w',
      selector: '#ai-opponent-captures',
      name: $('#ai-opponent-name').textContent
    }
  ];
  trays.forEach(({ color, selector, name }) => {
    const tray = $(selector);
    const captures = capturedByColor[color];
    tray.hidden = captures.length === 0;
    if (!captures.length) {
      tray.replaceChildren();
      return;
    }
    const pieces = captures.map(({ type, color: capturedColor }) => {
      const colorName = capturedColor === 'w' ? 'White' : 'Black';
      const piece = el(
        'span',
        TRAINING_GLYPH[capturedColor][type] + '\uFE0E',
        `ai-captured-piece ${capturedColor === 'w' ? 'captured-white' : 'captured-black'}`
      );
      piece.setAttribute('role', 'img');
      piece.setAttribute('aria-label', `${colorName} ${pieceNames[type]} captured`);
      return piece;
    });
    tray.setAttribute(
      'aria-label',
      `Pieces captured by ${name}: ${captures.map(({ type }) => pieceNames[type]).join(', ')}`
    );
    tray.replaceChildren(el('span', 'TAKES', 'ai-captured-label'), ...pieces);
  });
}

function startTrainingGame(color) {
  stopTrainingEngine();
  stopAdvantageTrack();
  clearTrainingAdvantageEffects();
  trainingUserColor = color === 'b' ? 'b' : 'w';
  trainingSelectedSquare = null;
  trainingMateAnnounced = false;
  trainingChess = new Chess();
  initializeTrainingPieceTracking();
  trainingUserTurnStartedAt = trainingUserColor === 'w' ? performance.now() : 0;
  $('#ai-move-commentary').textContent = 'Make a move and I’ll share a quick comment.';
  renderTrainingPlayerProfiles();
  document.querySelectorAll('[data-ai-color]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.aiColor === trainingUserColor));
  });
  renderTrainingBoard();
  if (trainingUserColor === 'b') {
    setTimeout(requestTrainingAiMove, 250);
  }
}

function renderTrainingBoard() {
  if (!trainingChess) return;
  const board = $('#ai-board');
  const boardFlipped = trainingUserColor === 'b';
  const orientation = boardFlipped ? 'black' : 'white';
  const history = trainingChess.history({ verbose: true });
  renderTrainingCapturedPieces(history);
  const empoweredQueenColors = getQueenCaptureColors(history);
  const ranks = boardFlipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
  const files = boardFlipped ? [...'hgfedcba'] : [...'abcdefgh'];
  const position = trainingChess.board();
  const legalMoves = trainingSelectedSquare
    ? trainingChess.moves({ square: trainingSelectedSquare, verbose: true })
    : [];
  const legalTargets = new Set(legalMoves.map((move) => move.to));
  const captureTargets = new Set(legalMoves.filter((move) => move.captured).map((move) => move.to));
  if (board.dataset.orientation !== orientation || board.children.length !== 64) {
    const squares = [];
    ranks.forEach((rank, row) => {
      files.forEach((file, column) => {
        const cell = el('div', '', (row + column) % 2 ? 'd' : 'l');
        cell.dataset.square = file + rank;
        cell.onclick = () => clickTrainingSquare(cell.dataset.square);
        squares.push(cell);
      });
    });
    board.replaceChildren(...squares);
    board.dataset.orientation = orientation;
  }
  const cells = new Map([...board.children].map((cell) => [cell.dataset.square, cell]));

  ranks.forEach((rank, row) => {
    files.forEach((file, column) => {
      const piece = position[8 - rank]?.['abcdefgh'.indexOf(file)];
      const square = file + rank;
      const cell = cells.get(square);
      cell.className = (row + column) % 2 ? 'd' : 'l';
      if (legalTargets.has(square)) cell.classList.add(captureTargets.has(square) ? 'legal-capture' : 'legal');
      const pieceElement = cell.firstElementChild;
      if (!piece) {
        pieceElement?.remove();
      } else if (pieceElement) {
        pieceElement.textContent = TRAINING_GLYPH[piece.color][piece.type] + '\uFE0E';
        pieceElement.className = piece.color;
        if (piece.type === 'q' && empoweredQueenColors.has(piece.color)) {
          pieceElement.classList.add('queen-capture-transform');
        }
      } else {
        const pieceElement = el('span', TRAINING_GLYPH[piece.color][piece.type] + '\uFE0E', piece.color);
        if (piece.type === 'q' && empoweredQueenColors.has(piece.color)) {
          pieceElement.classList.add('queen-capture-transform');
        }
        cell.append(pieceElement);
      }
    });
  });
  renderTrainingAdvantageEffects();

  board.setAttribute('aria-label', `${boardFlipped ? 'Black' : 'White'} perspective chessboard`);
  const status = $('#ai-game-status');
  if (trainingChess.isCheckmate()) {
    const winner = trainingChess.turn() === 'w' ? 'b' : 'w';
    status.textContent = winner === trainingUserColor
      ? 'Checkmate — you win!'
      : 'Checkmate — your style AI wins.';
  } else if (trainingChess.isDraw()) {
    status.textContent = 'Draw — start a new game when you are ready.';
  } else if (trainingChess.turn() === trainingUserColor) {
    status.textContent = trainingChess.isCheck() ? 'Your move — check!' : 'Your move.';
  } else {
    status.textContent = trainingAiThinking ? 'Your style AI is thinking…' : 'Your style AI is to move.';
  }

  const rows = [];
  const playerName = chessPlayerProfile?.name || chessPlayerProfile?.username || historyUsername || 'You';
  history.forEach((move, index) => {
    const moveNumber = Math.floor(index / 2) + 1;
    const moveLabel = move.color === 'w' ? `${moveNumber}.` : `${moveNumber}...`;
    const sideName = move.color === 'w' ? 'White' : 'Black';
    const actorName = move.color === trainingUserColor ? playerName : `${playerName} AI`;
    const row = el('li', '', `ai-move-row${index === history.length - 1 ? ' ai-move-current' : ''}`);
    row.setAttribute('aria-label', `${moveLabel} ${sideName}, ${actorName}: ${move.san}`);
    row.append(
      el('span', moveLabel, 'ai-move-number'),
      el('span', actorName, 'ai-move-actor'),
      el('span', sideName, 'ai-move-side'),
      el('strong', move.san, 'ai-move-san')
    );
    rows.push(row);
  });
  $('#ai-moves').replaceChildren(...rows);
  $('#ai-moves').scrollTop = $('#ai-moves').scrollHeight;
}

function animateTrainingMove(move) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const pairs = [[move.from, move.to]];
  const rank = move.from[1];
  if (move.flags.includes('k')) pairs.push([`h${rank}`, `f${rank}`]);
  if (move.flags.includes('q')) pairs.push([`a${rank}`, `d${rank}`]);
  pairs.forEach(([from, to]) => {
    const source = $(`#ai-board [data-square="${from}"]`);
    const destination = $(`#ai-board [data-square="${to}"]`);
    const piece = destination?.firstElementChild;
    if (!source || !destination || !piece) return;
    const start = source.getBoundingClientRect();
    const end = destination.getBoundingClientRect();
    trainingMoveAnimations.get(piece)?.cancel();
    const animation = piece.animate(
      [{ transform: `translate(${start.left - end.left}px, ${start.top - end.top}px)` }, { transform: 'none' }],
      { duration: 500, easing: 'cubic-bezier(.22,.61,.36,1)' }
    );
    trainingMoveAnimations.set(piece, animation);
    animation.onfinish = () => {
      if (trainingMoveAnimations.get(piece) === animation) trainingMoveAnimations.delete(piece);
    };
    animation.oncancel = () => {
      if (trainingMoveAnimations.get(piece) === animation) trainingMoveAnimations.delete(piece);
    };
  });
}

function clearTrainingAdvantageEffects() {
  const board = $('#ai-board');
  clearTimeout(trainingCaptureFireTimer);
  trainingCaptureFireTimer = null;
  trainingAdvantageState = null;
  trainingPieceIds.clear();
  trainingPieceCaptureCounts.clear();
  trainingCaptureFirePieceId = null;
  trainingPieceSequence = 0;
  board.classList.remove('lead-fire-white', 'lead-fire-black');
  board.querySelectorAll('.on-fire, .capture-streak').forEach((square) => {
    square.classList.remove('on-fire', 'capture-streak');
  });
}

function initializeTrainingPieceTracking() {
  trainingPieceIds.clear();
  trainingPieceCaptureCounts.clear();
  trainingPieceSequence = 0;
  trainingChess.board().forEach((rank, row) => {
    rank.forEach((piece, column) => {
      if (!piece) return;
      const pieceId = `training-piece-${++trainingPieceSequence}`;
      const square = `${'abcdefgh'[column]}${8 - row}`;
      trainingPieceIds.set(square, pieceId);
      trainingPieceCaptureCounts.set(pieceId, 0);
    });
  });
}

function trackTrainingPieceMove(move) {
  let pieceId = trainingPieceIds.get(move.from);
  if (!pieceId) {
    pieceId = `training-piece-${++trainingPieceSequence}`;
    trainingPieceCaptureCounts.set(pieceId, 0);
  }

  if (move.captured) {
    const capturedSquare = move.flags.includes('e') ? `${move.to[0]}${move.from[1]}` : move.to;
    trainingPieceIds.delete(capturedSquare);
    trainingPieceCaptureCounts.set(pieceId, (trainingPieceCaptureCounts.get(pieceId) || 0) + 1);
    trainingCaptureFirePieceId = pieceId;
    clearTimeout(trainingCaptureFireTimer);
    trainingCaptureFireTimer = setTimeout(() => {
      if (trainingCaptureFirePieceId !== pieceId) return;
      trainingCaptureFirePieceId = null;
      renderTrainingAdvantageEffects();
    }, 1600);
  }

  trainingPieceIds.delete(move.from);
  trainingPieceIds.set(move.to, pieceId);
  if (move.flags.includes('k') || move.flags.includes('q')) {
    const rank = move.color === 'w' ? '1' : '8';
    const rookFrom = move.flags.includes('k') ? `h${rank}` : `a${rank}`;
    const rookTo = move.flags.includes('k') ? `f${rank}` : `d${rank}`;
    const rookId = trainingPieceIds.get(rookFrom);
    trainingPieceIds.delete(rookFrom);
    if (rookId) trainingPieceIds.set(rookTo, rookId);
  }
}

function renderTrainingAdvantageEffects() {
  const board = $('#ai-board');
  board.classList.remove('lead-fire-white', 'lead-fire-black');
  board.querySelectorAll('[data-square]').forEach((square) => {
    const pieceId = trainingPieceIds.get(square.dataset.square);
    const captureCount = pieceId ? trainingPieceCaptureCounts.get(pieceId) || 0 : 0;
    square.classList.toggle('on-fire', pieceId === trainingCaptureFirePieceId);
    square.classList.toggle('capture-streak', captureCount > 2);
  });
}

function updateTrainingAdvantage() {
  if (!trainingChess) return;
  const materialMargin = getMaterialBalance(trainingChess.fen())
    * (trainingUserColor === 'w' ? 1 : -1);
  const previous = trainingAdvantageState;
  const playerLeading = materialMargin > 4;
  const opponentColor = trainingUserColor === 'w' ? 'b' : 'w';
  const currentLeaderColor = materialMargin > 0
    ? trainingUserColor
    : materialMargin < 0
      ? opponentColor
      : null;

  syncAdvantageTrack(playerLeading, currentLeaderColor, 'training');
  trainingAdvantageState = { playerLeading, critical: materialMargin >= 10 };
  if (playerLeading && !previous?.playerLeading) playLeaderRoar();
  if (materialMargin >= 10 && !previous?.critical) playDemolishSound();
}

function recordTrainingUserMoveTime() {
  const elapsed = trainingUserTurnStartedAt ? performance.now() - trainingUserTurnStartedAt : 0;
  trainingUserTurnStartedAt = 0;
  if (!trainingStyle || elapsed < 250 || elapsed > 180000) return;
  const previous = trainingStyle.averageMoveTimeMs || elapsed;
  trainingStyle.averageMoveTimeMs = previous * 0.7 + elapsed * 0.3;
}

function describeTrainingMove(move) {
  const pieceNames = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  const playerName = chessPlayerProfile?.name || chessPlayerProfile?.username || historyUsername || 'You';
  if (move.san.includes('#')) return `Checkmate, ${playerName}! Well played with ${move.san}.`;
  if (move.san.includes('+')) {
    return `Check, ${playerName}! Your ${pieceNames[move.piece]} puts my king under pressure with ${move.san}.`;
  }
  if (move.captured) {
    const pieceId = trainingPieceIds.get(move.to);
    const captureCount = pieceId ? trainingPieceCaptureCounts.get(pieceId) || 0 : 0;
    if (captureCount > 2) {
      return `That is capture number ${captureCount} for your ${pieceNames[move.piece]}, ${playerName}! It is glowing green now.`;
    }
    return `Nice capture, ${playerName} - your ${pieceNames[move.piece]} took my ${pieceNames[move.captured]} with ${move.san}.`;
  }
  if (move.flags.includes('k') || move.flags.includes('q')) {
    return `Good castle, ${playerName}; your king is tucked away with ${move.san}.`;
  }
  if (move.promotion) return `Promotion, ${playerName}! Your pawn became a ${pieceNames[move.promotion]} with ${move.san}.`;
  if (move.piece === 'n') return `Nice move, ${playerName}. Your knight moved to ${move.to}.`;
  if (move.piece === 'p' && ['d', 'e'].includes(move.to[0])) {
    return `Nice move, ${playerName}. You're claiming central space with ${move.san}.`;
  }
  return `I see your ${pieceNames[move.piece]} on ${move.to}, ${playerName}. I'll find a reply to ${move.san}.`;
}

function getTrainingPlayerName() {
  return chessPlayerProfile?.name || chessPlayerProfile?.username || historyUsername || 'You';
}

function showTrainingQueenCapture(move) {
  if (move.captured !== 'q') return;
  const loserColor = move.color === 'w' ? 'b' : 'w';
  const loserName = loserColor === trainingUserColor
    ? getTrainingPlayerName()
    : `${getTrainingPlayerName()} AI`;
  triggerQueenLostAnimation(loserName, loserColor);
}

function finishTrainingMatch() {
  if (!trainingChess?.isGameOver()) return;
  stopAdvantageTrack();
  stopTrainingEngine();
  if (!trainingChess.isCheckmate() || trainingMateAnnounced) return;

  trainingMateAnnounced = true;
  const winnerColor = trainingChess.turn() === 'w' ? 'b' : 'w';
  const playerName = getTrainingPlayerName();
  const makePlayer = (color, isWinner) => {
    const isUser = color === trainingUserColor;
    const username = isUser ? playerName : `${playerName} AI`;
    const profileUsername = isUser
      ? chessPlayerProfile?.username || historyUsername
      : null;
    return {
      username,
      profileUsername,
      skipProfile: !profileUsername,
      color,
      result: isWinner ? 'Winner' : 'Checkmated'
    };
  };
  const winner = makePlayer(winnerColor, true);
  const loserColor = winnerColor === 'w' ? 'b' : 'w';
  const loser = makePlayer(loserColor, false);
  triggerCheckmateAnimation(`${winner.username} wins by checkmate`, [winner, loser]);
}

function clickTrainingSquare(square) {
  if (!trainingChess || trainingChess.isGameOver() || trainingAiThinking
    || trainingChess.turn() !== trainingUserColor) return;
  const piece = trainingChess.get(square);
  if (!trainingSelectedSquare) {
    if (piece?.color === trainingUserColor) {
      trainingSelectedSquare = square;
      renderTrainingBoard();
    }
    return;
  }
  if (piece?.color === trainingUserColor) {
    trainingSelectedSquare = square;
    renderTrainingBoard();
    return;
  }

  try {
    const move = trainingChess.move({ from: trainingSelectedSquare, to: square, promotion: 'q' });
    trainingSelectedSquare = null;
    if (!move) return;
    trackTrainingPieceMove(move);
    showTrainingQueenCapture(move);
    recordTrainingUserMoveTime();
    updateTrainingAdvantage();
    $('#ai-move-commentary').textContent = describeTrainingMove(move);
    playMoveSound();
    if (trainingChess.isCheck()) playCheckSound();
    renderTrainingBoard();
    animateTrainingMove(move);
    if (trainingChess.isGameOver()) finishTrainingMatch();
    else setTimeout(requestTrainingAiMove, 180);
  } catch {
    trainingSelectedSquare = null;
    renderTrainingBoard();
  }
}

function trainingAiDelayMs() {
  const playerPace = trainingStyle?.averageMoveTimeMs || 3500;
  return Math.round(Math.max(1200, Math.min(5000, playerPace * 0.55)));
}

function scheduleTrainingAiMove(move, requestId) {
  const elapsed = performance.now() - trainingAiThinkingStartedAt;
  const remainingDelay = Math.max(0, trainingAiDelayMs() - elapsed);
  trainingAiTimer = setTimeout(() => applyTrainingAiMove(move, requestId), remainingDelay);
}

function requestTrainingAiMove() {
  if ($('#training-ai').hidden || !trainingChess || trainingChess.isGameOver() || trainingChess.turn() === trainingUserColor
    || trainingAiThinking) return;
  trainingAiThinking = true;
  trainingAiThinkingStartedAt = performance.now();
  const requestId = ++trainingAiRequestId;
  renderTrainingBoard();

  const position = trainingStyle?.book.get(trainingBookKey(trainingChess.fen()));
  if (position) {
    const legalMoves = trainingChess.moves({ verbose: true });
    const candidates = [...position.moves.values()].sort((a, b) => b.count - a.count);
    const recorded = candidates.map((candidate) => ({
      candidate,
      move: legalMoves.find((move) => move.from === candidate.from
        && move.to === candidate.to
        && (move.promotion || '') === (candidate.promotion || ''))
    })).find((option) => option.move);
    if (recorded) {
      scheduleTrainingAiMove(recorded.move, requestId);
      return;
    }
  }

  trainingWorkerPending = { requestId, fen: trainingChess.fen(), started: false };
  startTrainingEngine();
  startPendingTrainingSearch();
}

function startTrainingEngine() {
  if (trainingWorker) return;
  try {
    const worker = new Worker(ENGINE_URL, { name: 'cp-view-style-ai' });
    trainingWorker = worker;
    worker.onmessage = (event) => handleTrainingEngineMessage(worker, String(event.data));
    worker.onerror = () => failTrainingEngine(worker, 'Stockfish failed to load. Check the local engine assets.');
    trainingWorkerTimer = setTimeout(
      () => failTrainingEngine(worker, 'Stockfish did not finish initializing. Start a new game to try again.'),
      TRAINING_ENGINE_TIMEOUT_MS
    );
    worker.postMessage('uci');
  } catch (error) {
    failTrainingEngine(null, `Stockfish could not start: ${error.message}`);
  }
}

function handleTrainingEngineMessage(worker, line) {
  if (worker !== trainingWorker) return;
  if (line === 'uciok') {
    worker.postMessage('setoption name Threads value 1');
    worker.postMessage(`setoption name Skill Level value ${trainingStyle?.skillLevel || 8}`);
    worker.postMessage('isready');
  } else if (line === 'readyok') {
    clearTimeout(trainingWorkerTimer);
    trainingWorkerReady = true;
    startPendingTrainingSearch();
  } else if (line.startsWith('bestmove ')) {
    clearTimeout(trainingWorkerTimer);
    const pending = trainingWorkerPending;
    trainingWorkerPending = null;
    if (!pending || pending.requestId !== trainingAiRequestId) return;
    const match = line.match(/^bestmove ([a-h][1-8])([a-h][1-8])([qrbn])?/i);
    if (!match) {
      failTrainingEngine(worker, 'Stockfish did not return a legal move. Start a new game to try again.');
      return;
    }
    scheduleTrainingAiMove({ from: match[1], to: match[2], promotion: match[3] }, pending.requestId);
  }
}

function startPendingTrainingSearch() {
  const pending = trainingWorkerPending;
  if (!trainingWorkerReady || !pending || pending.started || !trainingWorker) return;
  pending.started = true;
  trainingWorker.postMessage(`position fen ${pending.fen}`);
  trainingWorker.postMessage(`go movetime ${TRAINING_ENGINE_MOVE_TIME_MS}`);
  trainingWorkerTimer = setTimeout(
    () => failTrainingEngine(trainingWorker, 'Stockfish took too long to find a move. Start a new game to try again.'),
    TRAINING_ENGINE_TIMEOUT_MS
  );
}

function applyTrainingAiMove(moveData, requestId) {
  if (requestId !== trainingAiRequestId || !trainingChess || trainingChess.isGameOver()) return;
  try {
    const move = trainingChess.move(moveData);
    trainingAiThinking = false;
    if (!move) {
      trainingAiThinkingStartedAt = 0;
      $('#ai-game-status').textContent = 'The AI move was not legal. Start a new game to continue.';
      return;
    }
    trackTrainingPieceMove(move);
    showTrainingQueenCapture(move);
    trainingAiThinkingStartedAt = 0;
    updateTrainingAdvantage();
    playMoveSound();
    if (trainingChess.isCheck()) playCheckSound();
    renderTrainingBoard();
    animateTrainingMove(move);
    if (trainingChess.isGameOver()) finishTrainingMatch();
    else trainingUserTurnStartedAt = performance.now();
  } catch (error) {
    failTrainingEngine(null, `The AI could not complete its move: ${error.message}`);
  }
}

function failTrainingEngine(worker, message) {
  if (worker && worker !== trainingWorker) return;
  clearTimeout(trainingWorkerTimer);
  trainingWorker?.terminate();
  trainingWorker = null;
  trainingWorkerReady = false;
  trainingWorkerPending = null;
  trainingAiThinking = false;
  $('#ai-game-status').textContent = 'Your style AI could not make a move.';
  $('#ai-game-status').textContent += ` ${message}`;
}

function loadHistoryAvatar(username, avatar) {
  getChessProfile(username).then((profile) => {
    if (!profile.avatar) return;
    const image = Object.assign(document.createElement('img'), { src: profile.avatar, alt: '' });
    image.onerror = () => {
      image.remove();
      avatar.textContent = username[0].toUpperCase();
    };
    avatar.replaceChildren(image);
  }).catch(() => {
    avatar.title = `${username} profile photo is unavailable`;
  });
}

function openGame(game, name) {
  clearAdvantageEffects('review');
  reviewAnalysisRunId++;
  reviewAnalysis = null;
  reviewMateAnnounced = false;
  $('#analyze-game').textContent = 'Analyze game';
  $('#review-analysis-status').textContent = 'Analyze this game to classify every move.';
  $('#review-analysis-summary').textContent = '';
  currentGame = game;
  currentUser = name.toLowerCase();
  boardFlipped = game.black.username.toLowerCase() === currentUser;
  const chess = new Chess();
  chess.loadPgn(game.pgn);
  moves = chess.history({ verbose: true });
  reviewStartFen = moves[0]?.before ?? chess.fen();
  reviewMateWinner = chess.isCheckmate() ? (chess.turn() === 'w' ? 'b' : 'w') : null;
  ply = 0;
  $('#players').textContent = `${game.white.username} (White) vs ${game.black.username} (Black)`;
  $('#move-quality-white').textContent = game.white.username;
  $('#move-quality-white').title = `${game.white.username} (White)`;
  $('#move-quality-black').textContent = game.black.username;
  $('#move-quality-black').title = `${game.black.username} (Black)`;
  $('#wacc').textContent = game.accuracies?.white?.toFixed(1) ?? '–';
  $('#bacc').textContent = game.accuracies?.black?.toFixed(1) ?? '–';
  $('#review-wacc').textContent = game.accuracies?.white?.toFixed(1) ? `${game.accuracies.white.toFixed(1)}%` : '–';
  $('#review-bacc').textContent = game.accuracies?.black?.toFixed(1) ? `${game.accuracies.black.toFixed(1)}%` : '–';
  updateReviewAnalysisSummary({ grades: [] });
  renderMoves();
  render();
  show('summary');
}

function renderMoves() {
  const rows = [];
  for (let i = 0; i < moves.length; i += 2) {
    const li = el('li');
    li.append(
      el('span', `${i / 2 + 1}.`, 'move-number muted'),
      createReviewMoveButton(i),
      moves[i + 1] ? createReviewMoveButton(i + 1) : el('span')
    );
    rows.push(li);
  }
  $('#moves').replaceChildren(...rows);
  updateReviewMoveSelection();
}

function createReviewMoveButton(index) {
  const move = moves[index];
  const button = el('button', '', 'review-move');
  const grade = reviewAnalysis?.grades[index];
  button.type = 'button';
  button.dataset.ply = String(index + 1);
  button.append(el('span', move.san, 'move-san'));
  const delta = grade?.delta;
  const swingSign = delta > 0.05 ? '+' : delta < -0.05 ? '-' : '';
  const swing = delta === null || delta === undefined ? '' : ` ${swingSign}${Math.abs(delta).toFixed(1)}`;
  button.setAttribute('aria-label', `${getMoveDescription(move)} ${move.san}${grade ? ` — ${grade.label}${swing}` : ''}`);
  button.title = grade
    ? `${grade.label}${delta === null ? '' : ` · ${delta > 0.05 ? 'gained' : delta < -0.05 ? 'lost' : 'held'} ${Math.abs(delta).toFixed(1)} pawns from the moving player's perspective`}`
    : getMoveDescription(move);
  if (grade) {
    const className = grade.label.toLowerCase().replace(/\s+/g, '-');
    button.classList.add(`grade-${className}`);
    button.append(el('small', `${grade.label}${swing}`, 'move-grade'));
  }
  button.onclick = () => navigateToMove(index);
  return button;
}

function updateReviewMoveSelection() {
  document.querySelectorAll('#moves .review-move').forEach((button) => {
    button.classList.toggle('on', Number(button.dataset.ply) === ply);
  });
}

function keepReviewMoveVisible() {
  const list = $('#moves');
  const selected = list.querySelector('.review-move.on');
  if (!selected) return;
  const listBounds = list.getBoundingClientRect();
  const selectedBounds = selected.getBoundingClientRect();
  if (selectedBounds.top < listBounds.top) {
    list.scrollTop -= listBounds.top - selectedBounds.top;
  } else if (selectedBounds.bottom > listBounds.bottom) {
    list.scrollTop += selectedBounds.bottom - listBounds.bottom;
  }
}

function navigateToMove(index) {
  const targetPly = index + 1;
  if (targetPly === ply) {
    animateReviewMove(moves[index]);
    return;
  }
  ply = targetPly;
  render();
  evaluateCurrentReviewPosition();
  animateReviewMove(moves[index]);
  if (ply === moves.length && reviewMateWinner && !reviewMateAnnounced) {
    reviewMateAnnounced = true;
    const winner = reviewMateWinner === 'w' ? 'White' : 'Black';
    triggerCheckmateAnimation(`${winner} wins by checkmate`, getGameMatePlayers(currentGame, reviewMateWinner));
  }
}

function getMoveDescription(move) {
  const name = move.color === 'w' ? currentGame.white.username : currentGame.black.username;
  const colour = move.color === 'w' ? 'White' : 'Black';
  const pieceNames = { p: 'Pawn', n: 'Knight', b: 'Bishop', r: 'Rook', q: 'Queen', k: 'King' };
  return `${name} — ${colour} ${pieceNames[move.piece]}`;
}

function updateReviewMoveComment() {
  const last = moves[ply - 1];
  if (!last) {
    $('#move-player').textContent = 'Starting position';
    return;
  }
  const grade = reviewAnalysis?.grades[ply - 1];
  if (!grade) {
    $('#move-player').textContent = `${getMoveDescription(last)} played ${last.san} · Analyze the game to see its review.`;
    return;
  }
  if (grade.delta === null) {
    $('#move-player').textContent = `${getMoveDescription(last)} played ${last.san} · ${grade.label} · Evaluation unavailable.`;
    return;
  }
  const delta = grade.delta;
  const comment = delta > 0.05
    ? `improved by ${delta.toFixed(1)} pawns`
    : delta < -0.05
      ? `lost ${Math.abs(delta).toFixed(1)} pawns`
      : 'held the evaluation';
  $('#move-player').textContent = `${getMoveDescription(last)} played ${last.san} · ${grade.label} · ${comment}.`;
}

function render() {
  const last = moves[ply - 1];
  updateReviewMoveComment();
  const fen = last ? last.after : reviewStartFen;
  const squares = [];
  const ranks = boardFlipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
  const files = boardFlipped ? [...'hgfedcba'] : [...'abcdefgh'];
  const positionRows = fen.split(' ')[0].split('/');
  const empoweredQueenColors = getQueenCaptureColors(moves.slice(0, ply));
  const comebackSquare = isMaterialComeback(last) ? last.to : null;
  ranks.forEach((rank, r) => {
    const row = positionRows[8 - rank];
    const cells = row.replace(/\d/g, (n) => '.'.repeat(n));
    [...cells].forEach((_, f) => {
      const file = files[f];
      const square = file + rank;
      const p = cells['abcdefgh'.indexOf(file)];
      const div = el('div', '', (r + f) % 2 ? 'd' : 'l');
      div.dataset.square = square;
      if (last && (square === last.from || square === last.to)) div.classList.add('hit');
      if (last && square === last.to) div.classList.add('review-move-destination');
      if (p !== '.') {
        const color = p === p.toUpperCase() ? 'w' : 'b';
        const piece = el('span', GLYPH[p.toLowerCase()] + '\uFE0E', color);
        if (p.toLowerCase() === 'q' && empoweredQueenColors.has(color)) piece.classList.add('queen-capture-transform');
        if (square === comebackSquare) piece.classList.add('comeback-glow');
        div.append(piece);
      }
      squares.push(div);
    });
  });
  $('#board').replaceChildren(...squares);
  $('#board').setAttribute('aria-label', `${boardFlipped ? 'Black' : 'White'} perspective chessboard`);
  applyAdvantageEffects($('#board'), reviewAdvantageState);

  updateReviewMoveSelection();
  keepReviewMoveVisible();
  $('#review-ply').textContent = `${ply} / ${moves.length}`;
  $('#prev').disabled = ply === 0;
  $('#next').disabled = ply === moves.length;
}

let audio;
let moveSoundTimer;
let moveSoundRequest = 0;
function unlockAudio() {
  if (typeof AudioContext !== 'undefined') {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') audio.resume();
  }
}

function playDemolishSound() {
  audio ??= new AudioContext();
  audio.resume();
  const start = audio.currentTime;
  const duration = 0.65;
  const buffer = audio.createBuffer(1, Math.floor(audio.sampleRate * duration), audio.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const fade = 1 - i / samples.length;
    samples[i] = (Math.random() * 2 - 1) * fade * fade;
  }

  const noise = audio.createBufferSource();
  const filter = audio.createBiquadFilter();
  const crack = audio.createGain();
  noise.buffer = buffer;
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(1500, start);
  filter.frequency.exponentialRampToValueAtTime(110, start + duration);
  crack.gain.setValueAtTime(0.65, start);
  crack.gain.exponentialRampToValueAtTime(0.001, start + duration);
  noise.connect(filter).connect(crack).connect(audio.destination);
  noise.start(start);
  noise.stop(start + duration);

  const impact = audio.createOscillator();
  const rumble = audio.createGain();
  impact.type = 'triangle';
  impact.frequency.setValueAtTime(95, start);
  impact.frequency.exponentialRampToValueAtTime(34, start + 0.42);
  rumble.gain.setValueAtTime(0.5, start);
  rumble.gain.exponentialRampToValueAtTime(0.001, start + 0.42);
  impact.connect(rumble).connect(audio.destination);
  impact.start(start);
  impact.stop(start + 0.42);
}

function playLeaderRoar() {
  audio ??= new AudioContext();
  audio.resume();
  const start = audio.currentTime;
  const duration = 0.85;
  const growl = audio.createOscillator();
  const filter = audio.createBiquadFilter();
  const volume = audio.createGain();
  const rumble = audio.createOscillator();
  const rumbleVolume = audio.createGain();
  const wobble = audio.createOscillator();
  const wobbleDepth = audio.createGain();

  growl.type = 'sawtooth';
  growl.frequency.setValueAtTime(105, start);
  growl.frequency.exponentialRampToValueAtTime(34, start + duration);
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(520, start);
  filter.frequency.exponentialRampToValueAtTime(140, start + duration);
  volume.gain.setValueAtTime(0.001, start);
  volume.gain.linearRampToValueAtTime(0.2, start + 0.08);
  volume.gain.exponentialRampToValueAtTime(0.001, start + duration);
  growl.connect(filter).connect(volume).connect(audio.destination);
  growl.start(start);
  growl.stop(start + duration);

  rumble.type = 'triangle';
  rumble.frequency.setValueAtTime(55, start);
  rumble.frequency.exponentialRampToValueAtTime(27, start + duration);
  rumbleVolume.gain.setValueAtTime(0.001, start);
  rumbleVolume.gain.linearRampToValueAtTime(0.24, start + 0.1);
  rumbleVolume.gain.exponentialRampToValueAtTime(0.001, start + duration);
  rumble.connect(rumbleVolume).connect(audio.destination);
  rumble.start(start);
  rumble.stop(start + duration);

  wobble.frequency.setValueAtTime(7, start);
  wobbleDepth.gain.setValueAtTime(0.07, start);
  wobble.connect(wobbleDepth).connect(volume.gain);
  wobble.start(start);
  wobble.stop(start + duration);
}

function playCheckSound() {
  audio ??= new AudioContext();
  audio.resume();
  const start = audio.currentTime + 0.2;
  [880, 659].forEach((frequency, index) => {
    const at = start + index * 0.14;
    const oscillator = audio.createOscillator();
    const volume = audio.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, at);
    volume.gain.setValueAtTime(0.001, at);
    volume.gain.linearRampToValueAtTime(0.14, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.2);
    oscillator.connect(volume).connect(audio.destination);
    oscillator.start(at);
    oscillator.stop(at + 0.2);
  });
}

function playVictorySound() {
  audio ??= new AudioContext();
  audio.resume();
  const start = audio.currentTime + 0.02;
  const master = audio.createGain();
  master.gain.setValueAtTime(0.72, start);
  master.connect(audio.destination);

  const playNote = (frequency, delay, length, volume, type, cutoff, endFrequency = frequency) => {
    const at = start + delay;
    const oscillator = audio.createOscillator();
    const filter = audio.createBiquadFilter();
    const envelope = audio.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, at);
    oscillator.frequency.exponentialRampToValueAtTime(endFrequency, at + length);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, at);
    filter.Q.setValueAtTime(0.7, at);
    envelope.gain.setValueAtTime(0.001, at);
    envelope.gain.linearRampToValueAtTime(volume, at + Math.min(0.1, length / 4));
    envelope.gain.setValueAtTime(volume, at + length * 0.55);
    envelope.gain.exponentialRampToValueAtTime(0.001, at + length);
    oscillator.connect(filter).connect(envelope).connect(master);
    oscillator.start(at);
    oscillator.stop(at + length);
  };

  playNote(73.42, 0, 2.9, 0.13, 'sine', 170, 43.65);
  playNote(55, 0, 0.9, 0.17, 'sine', 180, 32.7);
  playNote(49, 0.82, 0.8, 0.1, 'sine', 160, 36.7);
  playNote(41.2, 1.62, 1.05, 0.08, 'sine', 140, 32.7);

  [146.83, 220, 293.66, 369.99, 440].forEach((frequency) => {
    playNote(frequency, 0.04, 2.7, 0.045, 'sawtooth', 1050);
  });
  [293.66, 369.99, 440, 587.33].forEach((frequency) => {
    playNote(frequency, 2.05, 1.25, 0.04, 'sawtooth', 1400);
  });
  [
    [587.33, 0.28],
    [739.99, 0.72],
    [880, 1.16],
    [1174.66, 1.62]
  ].forEach(([frequency, delay]) => {
    playNote(frequency, delay, 0.58, 0.07, 'triangle', 2400);
  });

  const whooshDuration = 1.35;
  const buffer = audio.createBuffer(1, Math.floor(audio.sampleRate * whooshDuration), audio.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const progress = i / samples.length;
    samples[i] = (Math.random() * 2 - 1) * progress * (1 - progress);
  }
  const whoosh = audio.createBufferSource();
  const whooshFilter = audio.createBiquadFilter();
  const whooshVolume = audio.createGain();
  whoosh.buffer = buffer;
  whooshFilter.type = 'bandpass';
  whooshFilter.frequency.setValueAtTime(300, start);
  whooshFilter.frequency.exponentialRampToValueAtTime(1900, start + 0.9);
  whooshFilter.frequency.exponentialRampToValueAtTime(850, start + whooshDuration);
  whooshVolume.gain.setValueAtTime(0.001, start);
  whooshVolume.gain.linearRampToValueAtTime(0.07, start + 0.55);
  whooshVolume.gain.exponentialRampToValueAtTime(0.001, start + whooshDuration);
  whoosh.connect(whooshFilter).connect(whooshVolume).connect(master);
  whoosh.start(start);
  whoosh.stop(start + whooshDuration);
}

function playMoveSound() {
  const sound = $('#piece-move-sound');
  const request = ++moveSoundRequest;
  clearTimeout(moveSoundTimer);
  sound.pause();
  sound.volume = 0.9;
  sound.currentTime = 1.05;
  sound.play().then(() => {
    if (request !== moveSoundRequest) return;
    moveSoundTimer = setTimeout(() => {
      if (request !== moveSoundRequest) return;
      sound.pause();
      if (sound.readyState > 0) sound.currentTime = 0;
    }, 600);
  }).catch((error) => {
    if (request !== moveSoundRequest) return;
    const status = !$('#training-ai').hidden
      ? $('#ai-game-status')
      : $('#review').hidden
        ? $('#live-evaluation-status')
        : $('#review-evaluation-status');
    status.textContent = `Chess piece sound could not play (${error.name}): ${error.message}`;
    console.error('Chess piece movement sound could not play.', error);
  });
}

function slide(from, to) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const at = (sq) => $(`#board [data-square="${sq}"]`);
  const piece = at(to).firstElementChild;
  if (!piece) return;
  const a = at(from).getBoundingClientRect();
  const b = at(to).getBoundingClientRect();
  piece.animate(
    [{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` }, { transform: 'none' }],
    { duration: 220, easing: 'ease-in-out' }
  );
}

function animateReviewMove(move, forward = true) {
  if (!move) return;
  const pairs = [[move.from, move.to]];
  const rank = move.from[1];
  if (move.flags.includes('k')) pairs.push(['h' + rank, 'f' + rank]);
  if (move.flags.includes('q')) pairs.push(['a' + rank, 'd' + rank]);
  pairs.forEach(([from, to]) => (forward ? slide(from, to) : slide(to, from)));
}

function step(n) {
  const next = Math.max(0, Math.min(moves.length, ply + n));
  if (next === ply) return;
  const forward = next > ply;
  const move = moves[forward ? ply : next];
  ply = next;
  render();
  evaluateCurrentReviewPosition();
  const announcesWin = forward && ply === moves.length && reviewMateWinner && !reviewMateAnnounced;
  if (forward && move.captured === 'q') {
    const loserColor = move.color === 'w' ? 'b' : 'w';
    const loserName = loserColor === 'w' ? currentGame.white.username : currentGame.black.username;
    triggerQueenLostAnimation(loserName, loserColor);
  }
  if (announcesWin) {
    reviewMateAnnounced = true;
    const winner = reviewMateWinner === 'w' ? 'White' : 'Black';
    triggerCheckmateAnimation(`${winner} wins by checkmate`, getGameMatePlayers(currentGame, reviewMateWinner));
  }

  animateReviewMove(move, forward);
  playMoveSound();
}
$('#prev').onclick = () => step(-1);
$('#next').onclick = () => step(1);
document.addEventListener('keydown', (e) => {
  if ($('#review').hidden) return;
  if (e.key === 'ArrowLeft') step(-1);
  if (e.key === 'ArrowRight') step(1);
});

function setLiveConnection(connection) {
  liveConnection = connection;
  connection.on('open', () => {
    if (liveColor === 'w') {
      connection.send({ type: 'setup', color: 'b', host: liveUsername || 'White player' });
    }
  });
  connection.on('data', (data) => {
    if (data.type === 'setup') {
      liveColor = data.color;
      liveOpponentUsername = data.host || 'White player';
      $('#live-status').textContent = `${data.host || 'Host'} vs ${liveUsername || 'Guest'} · You are ${liveColor === 'w' ? 'White' : 'Black'}`;
    } else if (data.type === 'hello') {
      liveOpponentUsername = data.username || 'Guest';
      $('#live-status').textContent = `${liveUsername || 'Host'} vs ${data.username || 'Guest'} · You are White`;
    } else if (data.type === 'move') {
      const move = liveChess.move({ from: data.move.from, to: data.move.to, promotion: data.move.promotion || 'q' });
      if (move) {
        liveSelected = null;
        if (move.captured === 'q') showLiveQueenCapture(move);
        playMoveSound();
        evaluateLivePosition(move);
        renderLiveBoard();
      }
    }
  });
  connection.on('close', () => {
    $('#room-status').textContent = 'The opponent disconnected.';
  });
}

function startLiveGame() {
  stopAdvantageTrack();
  clearAdvantageEffects('live');
  liveChess = new Chess();
  liveSelected = null;
  liveMateAnnounced = false;
  $('#live-layout').hidden = false;
  renderLiveBoard();
  evaluateLivePosition();
}

function renderLiveBoard() {
  if (!liveChess) return;
  const boardFlipped = liveColor === 'b';
  const history = liveChess.history({ verbose: true });
  const empoweredQueenColors = getQueenCaptureColors(history);
  const lastMove = history[history.length - 1];
  const comebackSquare = isMaterialComeback(lastMove) ? lastMove.to : null;
  const ranks = boardFlipped ? [1, 2, 3, 4, 5, 6, 7, 8] : [8, 7, 6, 5, 4, 3, 2, 1];
  const files = boardFlipped ? [...'hgfedcba'] : [...'abcdefgh'];
  const rows = liveChess.board();
  const legalTargets = liveSelected
    ? liveChess.moves({ square: liveSelected, verbose: true }).map((move) => move.to)
    : [];
  const squares = [];

  ranks.forEach((rank, r) => {
    files.forEach((file, f) => {
      const rowIndex = 8 - rank;
      const columnIndex = 'abcdefgh'.indexOf(file);
      const piece = rows[rowIndex]?.[columnIndex];
      const square = file + rank;
      const div = el('div', '', (r + f) % 2 ? 'd' : 'l');
      div.dataset.square = square;
      if (liveSelected === square) div.classList.add('selected');
      if (legalTargets.includes(square)) div.classList.add('legal');
      if (piece) {
        const pieceElement = el('span', GLYPH[piece.type] + '\uFE0E', piece.color === 'w' ? 'w' : 'b');
        if (piece.type === 'q' && empoweredQueenColors.has(piece.color)) pieceElement.classList.add('queen-capture-transform');
        if (square === comebackSquare) pieceElement.classList.add('comeback-glow');
        div.append(pieceElement);
      }
      div.onclick = () => clickLiveSquare(square);
      squares.push(div);
    });
  });
  $('#play-board').replaceChildren(...squares);
  applyAdvantageEffects($('#play-board'), liveAdvantageState);

  const rowsHtml = [];
  for (let i = 0; i < history.length; i += 2) {
    rowsHtml.push(el('li', `${i / 2 + 1}. ${history[i].san} ${history[i + 1]?.san || ''}`));
  }
  $('#live-moves').replaceChildren(...rowsHtml);

  if (liveChess.isCheckmate()) {
    const winnerColor = liveChess.turn() === 'w' ? 'b' : 'w';
    const winner = winnerColor === 'w' ? 'White' : 'Black';
    $('#live-status').textContent = `Checkmate — ${winner} wins`;
    if (!liveMateAnnounced) {
      liveMateAnnounced = true;
      triggerCheckmateAnimation(`${winner} wins by checkmate`, getLiveMatePlayers(winnerColor));
    }
  } else if (!$('#live-status').textContent) {
    $('#live-status').textContent = `You are ${liveColor === 'w' ? 'White' : 'Black'} · Waiting for opponent`;
  } else if (!$('#room-status').textContent.includes('opponent')) {
    $('#live-status').textContent = `${$('#live-status').textContent.split(' · ')[0]} · ${liveChess.turn() === liveColor ? 'Your turn' : 'Opponent turn'}`;
  }
}

function getGameMatePlayers(game, winnerColor) {
  const winnerSide = winnerColor === 'w' ? game.white : game.black;
  const loserSide = winnerColor === 'w' ? game.black : game.white;
  return [
    { username: winnerSide.username, rating: winnerSide.rating, color: winnerColor, result: 'Winner' },
    { username: loserSide.username, rating: loserSide.rating, color: winnerColor === 'w' ? 'b' : 'w', result: 'Checkmated' }
  ];
}

function getLiveMatePlayers(winnerColor) {
  const loserColor = winnerColor === 'w' ? 'b' : 'w';
  const playerName = (color) => color === liveColor
    ? liveUsername || (color === 'w' ? 'White player' : 'Black player')
    : liveOpponentUsername || 'Opponent';
  return [
    { username: playerName(winnerColor), color: winnerColor, result: 'Winner' },
    { username: playerName(loserColor), color: loserColor, result: 'Checkmated' }
  ];
}

function triggerCheckmateAnimation(message, players) {
  const celebration = $('#checkmate-celebration');
  playVictorySound();
  $('#checkmate-message').textContent = message;
  const request = ++mateProfileRequest;
  const profileCards = players.map((player) => {
    const card = el('article', '', `mate-player ${player.result === 'Checkmated' ? 'loser' : 'winner'}`);
    const avatar = el('div', player.username[0].toUpperCase(), 'mate-avatar');
    const details = el('div', '', 'mate-player-details');
    details.append(
      el('span', player.result, 'mate-result'),
      el('strong', player.username, 'mate-player-name'),
      el('span', `${player.color === 'w' ? 'White' : 'Black'}${player.rating ? ` · ${player.rating} rating` : ''}`, 'mate-player-meta')
    );
    card.append(avatar, details);
    if (player.result === 'Checkmated') {
      const king = el('span', player.color === 'w' ? '♔' : '♚', 'defeated-king');
      king.setAttribute('aria-label', `${player.color === 'w' ? 'White' : 'Black'} king defeated`);
      card.append(king);
    }
    if (!player.skipProfile) loadMateProfile(player, card, request);
    return card;
  });
  $('#mate-profiles').replaceChildren(...profileCards);
  celebration.hidden = false;
  celebration.classList.remove('show');
  void celebration.offsetWidth;
  celebration.classList.add('show');
}

function showLiveQueenCapture(move) {
  const loserColor = move.color === 'w' ? 'b' : 'w';
  const loserName = loserColor === liveColor
    ? liveUsername || (loserColor === 'w' ? 'White player' : 'Black player')
    : liveOpponentUsername || 'Opponent';
  triggerQueenLostAnimation(loserName, loserColor);
}

function triggerQueenLostAnimation(playerName, color) {
  const effect = $('#queen-capture-effect');
  const queen = $('#queen-lost-piece');
  queen.textContent = color === 'w' ? '♕' : '♛';
  queen.className = `queen-lost-piece ${color === 'w' ? 'white-queen' : 'black-queen'}`;
  $('#queen-lost-message').textContent = `${playerName} lost their queen`;
  effect.hidden = false;
  effect.classList.remove('show');
  void effect.offsetWidth;
  effect.classList.add('show');
  clearTimeout(queenAnimationTimer);
  queenAnimationTimer = setTimeout(() => {
    effect.classList.remove('show');
    effect.hidden = true;
  }, 2400);
}

function dismissCheckmateAnimation() {
  const celebration = $('#checkmate-celebration');
  celebration.classList.remove('show');
  celebration.hidden = true;
  mateProfileRequest++;
}

async function loadMateProfile(player, card, request) {
  try {
    const username = player.profileUsername || player.username;
    const profile = await getJson(`https://api.chess.com/pub/player/${encodeURIComponent(username)}`);
    if (request !== mateProfileRequest) return;
    card.querySelector('.mate-player-name').textContent = profile.name || profile.username || player.username;
    if (profile.avatar) {
      const image = Object.assign(document.createElement('img'), {
        src: profile.avatar,
        alt: `${username} profile`
      });
      image.onerror = () => image.remove();
      card.querySelector('.mate-avatar').replaceChildren(image);
    }
  } catch {
    if (request === mateProfileRequest) {
      card.querySelector('.mate-player-meta').textContent += ' · Chess.com profile unavailable';
    }
  }
}

function clickLiveSquare(square) {
  if (!liveChess || liveChess.turn() !== liveColor) return;
  audio ??= new AudioContext();
  audio.resume();
  const piece = liveChess.get(square);
  if (!liveSelected) {
    if (piece?.color === liveColor) {
      liveSelected = square;
      renderLiveBoard();
    }
    return;
  }
  if (piece?.color === liveColor) {
    liveSelected = square;
    renderLiveBoard();
    return;
  }
  try {
    const move = liveChess.move({ from: liveSelected, to: square, promotion: 'q' });
    if (move) {
      liveConnection?.send({ type: 'move', move: { from: move.from, to: move.to, promotion: move.promotion } });
      liveSelected = null;
      if (move.captured === 'q') showLiveQueenCapture(move);
      playMoveSound();
      evaluateLivePosition(move);
      renderLiveBoard();
    }
  } catch {
    liveSelected = null;
    renderLiveBoard();
  }
}

function makeRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const values = new Uint32Array(6);
  crypto.getRandomValues(values);
  return [...values].map((value) => chars[value % chars.length]).join('');
}

$('#create-room').onclick = () => {
  unlockAudio();
  if (!window.Peer) {
    $('#room-status').textContent = 'Live room service could not load.';
    return;
  }
  const code = makeRoomCode();
  const peerId = `cp-${code}`;
  liveColor = 'w';
  liveUsername = liveUsername || $('#username').value.trim() || 'White player';
  liveOpponentUsername = '';
  livePeer?.destroy();
  livePeer = new Peer(peerId);
  $('#room-status').textContent = `Creating room ${code}…`;
  livePeer.on('open', () => {
    $('#room-status').textContent = `Room code: ${code} — share this code`;
    startLiveGame();
  });
  livePeer.on('connection', (connection) => {
    setLiveConnection(connection);
    startLiveGame();
  });
  livePeer.on('error', (error) => {
    $('#room-status').textContent = error.type === 'unavailable-id'
      ? 'That room code is already in use. Try again.'
      : 'Could not create the room.';
  });
};

$('#join-room').onsubmit = (event) => {
  event.preventDefault();
  unlockAudio();
  if (!window.Peer) {
    $('#room-status').textContent = 'Live room service could not load.';
    return;
  }
  const code = $('#room-code').value.trim().replace(/^cp-/i, '').toUpperCase();
  if (!code) return;
  liveColor = 'b';
  liveUsername = liveUsername || $('#username').value.trim() || 'Guest';
  liveOpponentUsername = '';
  livePeer?.destroy();
  livePeer = new Peer();
  $('#room-status').textContent = `Joining room ${code}…`;
  livePeer.on('open', () => {
    liveConnection = livePeer.connect(`cp-${code}`, { reliable: true });
    setLiveConnection(liveConnection);
    liveConnection.on('open', () => {
      liveConnection.send({ type: 'hello', username: liveUsername });
      startLiveGame();
    });
  });
  livePeer.on('error', () => {
    $('#room-status').textContent = 'Could not join that room. Check the code.';
  });
};
