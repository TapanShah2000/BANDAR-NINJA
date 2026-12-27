(() => {
  'use strict';

  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;
  const FLOOR = 600;
  const GRAVITY = 2300;
  const MAX_DT = 1 / 30;

  const ui = {
    hud: document.getElementById('hud'),
    startScreen: document.getElementById('start-screen'),
    pauseScreen: document.getElementById('pause-screen'),
    resultScreen: document.getElementById('result-screen'),
    startButton: document.getElementById('start-button'),
    resumeButton: document.getElementById('resume-button'),
    restartButton: document.getElementById('restart-button'),
    pauseRestartButton: document.getElementById('pause-restart-button'),
    resultTitle: document.getElementById('result-title'),
    resultText: document.getElementById('result-text'),
    playerHealth: document.getElementById('player-health'),
    enemyHealth: document.getElementById('enemy-health'),
    playerFocus: document.getElementById('player-focus'),
    enemyFocus: document.getElementById('enemy-focus'),
    playerWins: document.getElementById('player-wins'),
    enemyWins: document.getElementById('enemy-wins'),
    timer: document.getElementById('timer'),
    roundLabel: document.getElementById('round-label')
  };

  const playerPalette = {
    primary: '#111827',
    secondary: '#e2e8f0',
    accent: '#ef4444',
    hair: '#f8fafc',
    skin: '#c98f6b',
    eye: '#fbbf24',
    scarf: '#dc2626',
    blade: '#e0f2fe'
  };

  const enemyPalette = {
    primary: '#1c1917',
    secondary: '#78350f',
    accent: '#f59e0b',
    hair: '#111827',
    skin: '#a97155',
    eye: '#fb923c',
    scarf: '#7c2d12',
    blade: '#fef3c7'
  };

  const keys = new Set();
  const pressed = new Set();
  const ambient = [];
  const stars = [];
  const camera = { shake: 0, flash: 0, flashColor: '255,255,255' };

  let player;
  let enemy;
  let gameState = 'menu';
  let visualTime = 0;
  let lastFrame = performance.now();
  let round = 1;
  let playerWins = 0;
  let enemyWins = 0;
  let roundTime = 99;
  let introTimer = 0;
  let roundEndTimer = 0;
  let hitStop = 0;
  let slowMo = 0;
  let announcement = { text: '', sub: '', time: 0 };
  let particles = [];
  let slashes = [];
  let floaters = [];
  let audioContext = null;

  for (let i = 0; i < 80; i += 1) {
    ambient.push({
      x: Math.random() * W,
      y: Math.random() * H,
      vx: -12 - Math.random() * 24,
      vy: -8 - Math.random() * 22,
      size: 1 + Math.random() * 3,
      phase: Math.random() * Math.PI * 2
    });
  }

  for (let i = 0; i < 70; i += 1) {
    stars.push({
      x: Math.random() * W,
      y: Math.random() * 360,
      size: 0.5 + Math.random() * 1.8,
      phase: Math.random() * Math.PI * 2
    });
  }

  class Fighter {
    constructor(x, facing, palette, isAI) {
      this.x = x;
      this.y = FLOOR;
      this.vx = 0;
      this.vy = 0;
      this.facing = facing;
      this.palette = palette;
      this.isAI = isAI;
      this.health = 100;
      this.focus = 0;
      this.grounded = true;
      this.blocking = false;
      this.attack = null;
      this.hurtTime = 0;
      this.invulnerable = 0;
      this.dodgeTime = 0;
      this.flash = 0;
      this.walkCycle = 0;
      this.combo = 0;
      this.comboTimer = 0;
      this.trail = [];
      this.trailTimer = 0;
      this.ko = false;
      this.aiTimer = 0;
      this.aiControls = emptyControls();
    }
  }

  function emptyControls() {
    return {
      left: false,
      right: false,
      jump: false,
      block: false,
      light: false,
      heavy: false,
      special: false,
      dodge: false
    };
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function lerp(a, b, amount) {
    return a + (b - a) * amount;
  }

  function canAct(fighter) {
    return !fighter.ko && fighter.hurtTime <= 0 && !fighter.attack && fighter.dodgeTime <= 0;
  }

  function getPlayerControls() {
    return {
      left: keys.has('KeyA') || keys.has('ArrowLeft'),
      right: keys.has('KeyD') || keys.has('ArrowRight'),
      jump: pressed.has('KeyW') || pressed.has('ArrowUp') || pressed.has('Space'),
      block: keys.has('KeyS') || keys.has('ArrowDown'),
      light: pressed.has('KeyJ'),
      heavy: pressed.has('KeyK'),
      special: pressed.has('KeyL'),
      dodge: pressed.has('ShiftLeft') || pressed.has('ShiftRight')
    };
  }

  function clearPressedControls(controls) {
    controls.jump = false;
    controls.light = false;
    controls.heavy = false;
    controls.special = false;
    controls.dodge = false;
  }

  function initAudio() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    if (!audioContext) audioContext = new AudioContextClass();
    if (audioContext.state === 'suspended') audioContext.resume();
  }

  function playTone(frequency, duration, type = 'sine', volume = 0.05, endFrequency = frequency) {
    if (!audioContext) return;
    const now = audioContext.currentTime;
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, now);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), now + duration);
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(gain);
    gain.connect(audioContext.destination);
    oscillator.start(now);
    oscillator.stop(now + duration);
  }

  function playNoise(duration = 0.1, volume = 0.08) {
    if (!audioContext) return;
    const length = Math.floor(audioContext.sampleRate * duration);
    const buffer = audioContext.createBuffer(1, length, audioContext.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / length);
    }
    const source = audioContext.createBufferSource();
    const filter = audioContext.createBiquadFilter();
    const gain = audioContext.createGain();
    filter.type = 'lowpass';
    filter.frequency.value = 1400;
    gain.gain.setValueAtTime(volume, audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + duration);
    source.buffer = buffer;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(audioContext.destination);
    source.start();
  }

  function startAttack(fighter, type) {
    const configs = {
      light: { duration: 0.28, activeStart: 0.09, activeEnd: 0.17, damage: 7, range: 112, knockback: 190, focus: 9, lunge: 160 },
      heavy: { duration: 0.46, activeStart: 0.18, activeEnd: 0.29, damage: 14, range: 142, knockback: 360, focus: 12, lunge: 240 },
      special: { duration: 0.72, activeStart: 0.25, activeEnd: 0.4, damage: 25, range: 192, knockback: 560, focus: 0, lunge: 520 }
    };
    const config = configs[type];
    if (!config) return;
    if (type === 'special') {
      if (fighter.focus < 50) return;
      fighter.focus -= 50;
      slowMo = 0.45;
      camera.flash = 0.34;
      camera.flashColor = '239,68,68';
      announcement = { text: 'SHADOW RUSH', sub: '', time: 0.7 };
      playTone(220, 0.5, 'sawtooth', 0.07, 880);
      playNoise(0.28, 0.1);
    } else if (type === 'heavy') {
      playTone(130, 0.16, 'sawtooth', 0.045, 70);
    } else {
      playTone(330, 0.08, 'triangle', 0.025, 220);
    }
    fighter.attack = { type, time: 0, hit: false, ...config };
    fighter.blocking = false;
    fighter.vx = fighter.facing * config.lunge;
  }

  function startDodge(fighter, controls) {
    if (fighter.focus < 15) return;
    fighter.focus -= 15;
    const direction = controls.left ? -1 : controls.right ? 1 : -fighter.facing;
    fighter.dodgeTime = 0.34;
    fighter.invulnerable = 0.38;
    fighter.vx = direction * 760;
    fighter.attack = null;
    fighter.trailTimer = 0;
    playTone(520, 0.12, 'triangle', 0.03, 120);
  }

  function addFloater(x, y, text, color) {
    floaters.push({ x, y, text, color, life: 0.85, maxLife: 0.85 });
  }

  function spawnHit(x, y, type, blocked) {
    const color = blocked ? '#93c5fd' : type === 'special' ? '#f87171' : type === 'heavy' ? '#fbbf24' : '#e2e8f0';
    slashes.push({ x, y, life: 0.24, maxLife: 0.24, color, radius: type === 'special' ? 120 : type === 'heavy' ? 88 : 62 });
    const count = type === 'special' ? 34 : type === 'heavy' ? 22 : 12;
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 90 + Math.random() * (type === 'special' ? 620 : 360);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 80,
        gravity: 700,
        size: 2 + Math.random() * 5,
        color,
        life: 0.35 + Math.random() * 0.45,
        maxLife: 0.8,
        shape: Math.random() > 0.45 ? 'line' : 'circle'
      });
    }
  }

  function applyHit(attacker, defender, attack) {
    if (defender.invulnerable > 0) {
      addFloater(defender.x, defender.y - 190, 'DODGE', '#93c5fd');
      return;
    }
    const blocked = defender.blocking && defender.grounded;
    let damage = attack.damage;
    let knockback = attack.knockback;
    if (blocked) {
      damage = Math.max(1, Math.round(damage * 0.22));
      knockback *= 0.35;
      defender.focus = Math.min(100, defender.focus + 8);
      playTone(240, 0.08, 'square', 0.035, 180);
    } else {
      defender.attack = null;
      defender.blocking = false;
      defender.hurtTime = attack.type === 'light' ? 0.18 : attack.type === 'heavy' ? 0.32 : 0.5;
      defender.vx = attacker.facing * knockback;
      if (attack.type !== 'light') {
        defender.vy = -360;
        defender.grounded = false;
      }
      defender.flash = 1;
      attacker.combo = attacker.comboTimer > 0 ? attacker.combo + 1 : 1;
      attacker.comboTimer = 1.1;
      playNoise(attack.type === 'special' ? 0.2 : 0.1, attack.type === 'special' ? 0.16 : 0.1);
      playTone(attack.type === 'light' ? 170 : 105, 0.12, 'square', 0.05, 55);
    }
    defender.health = Math.max(0, defender.health - damage);
    attacker.focus = Math.min(100, attacker.focus + attack.focus);
    defender.focus = Math.min(100, defender.focus + damage * 0.35);
    const hitX = (attacker.x + defender.x) / 2;
    const hitY = Math.min(attacker.y, defender.y) - 105;
    spawnHit(hitX, hitY, attack.type, blocked);
    addFloater(hitX, hitY - 45, blocked ? 'BLOCK' : `-${damage}`, blocked ? '#93c5fd' : attacker.palette.accent);
    camera.shake = attack.type === 'special' ? 24 : attack.type === 'heavy' ? 15 : 8;
    camera.flash = attack.type === 'special' ? 0.25 : attack.type === 'heavy' ? 0.12 : 0.05;
    camera.flashColor = blocked ? '147,197,253' : '255,255,255';
    hitStop = attack.type === 'special' ? 0.12 : attack.type === 'heavy' ? 0.075 : 0.04;
    if (attack.type === 'special') slowMo = 0.5;
    if (defender.health <= 0) {
      defender.ko = true;
      announcement = { text: 'K.O.', sub: '', time: 1.5 };
      slowMo = 0.8;
      playTone(90, 0.8, 'sawtooth', 0.09, 35);
    }
  }

  function updateAttack(fighter, dt, opponent) {
    const attack = fighter.attack;
    attack.time += dt;
    if (!attack.hit && attack.time >= attack.activeStart && attack.time <= attack.activeEnd) {
      const inRange = Math.abs(opponent.x - fighter.x) <= attack.range && Math.abs(opponent.y - fighter.y) < 135;
      if (inRange) {
        attack.hit = true;
        applyHit(fighter, opponent, attack);
      }
    }
    if (attack.time >= attack.duration) {
      fighter.attack = null;
      fighter.vx *= 0.3;
    }
  }

  function updateFighter(fighter, dt, opponent, controls) {
    fighter.flash = Math.max(0, fighter.flash - dt * 5);
    fighter.invulnerable = Math.max(0, fighter.invulnerable - dt);
    fighter.hurtTime = Math.max(0, fighter.hurtTime - dt);
    fighter.comboTimer = Math.max(0, fighter.comboTimer - dt);
    if (fighter.comboTimer <= 0) fighter.combo = 0;
    fighter.trailTimer -= dt;
    for (const trail of fighter.trail) trail.life -= dt;
    fighter.trail = fighter.trail.filter((trail) => trail.life > 0);

    if (fighter.ko) {
      fighter.vx *= Math.max(0, 1 - 5 * dt);
    } else if (fighter.dodgeTime > 0) {
      fighter.dodgeTime -= dt;
      fighter.vx *= Math.max(0, 1 - 2 * dt);
      if (fighter.trailTimer <= 0) {
        fighter.trail.push({ x: fighter.x, y: fighter.y, facing: fighter.facing, life: 0.28 });
        fighter.trailTimer = 0.035;
      }
    } else if (fighter.attack) {
      updateAttack(fighter, dt, opponent);
      fighter.vx *= Math.max(0, 1 - 5 * dt);
    } else if (fighter.hurtTime <= 0) {
      fighter.blocking = controls.block && fighter.grounded;
      if (canAct(fighter)) {
        if (controls.dodge) startDodge(fighter, controls);
        else if (controls.special) startAttack(fighter, 'special');
        else if (controls.heavy) startAttack(fighter, 'heavy');
        else if (controls.light) startAttack(fighter, 'light');
        else if (controls.jump && fighter.grounded) {
          fighter.vy = -900;
          fighter.grounded = false;
          playTone(300, 0.12, 'sine', 0.025, 600);
        }
      }
      if (!fighter.attack && fighter.dodgeTime <= 0 && fighter.hurtTime <= 0) {
        const direction = (controls.right ? 1 : 0) - (controls.left ? 1 : 0);
        if (direction !== 0 && !fighter.blocking) {
          fighter.vx = direction * 330;
          if (fighter.grounded) fighter.walkCycle += dt * 12;
        } else {
          fighter.vx *= Math.max(0, 1 - 14 * dt);
        }
        fighter.facing = opponent.x >= fighter.x ? 1 : -1;
      }
    } else {
      fighter.blocking = false;
      fighter.vx *= Math.max(0, 1 - 4 * dt);
    }

    fighter.vy += GRAVITY * dt;
    fighter.x += fighter.vx * dt;
    fighter.y += fighter.vy * dt;
    if (fighter.y >= FLOOR) {
      fighter.y = FLOOR;
      fighter.vy = 0;
      fighter.grounded = true;
    } else {
      fighter.grounded = false;
    }
    fighter.x = clamp(fighter.x, 70, W - 70);
  }

  function updateAI(ai, opponent, dt) {
    ai.aiTimer -= dt;
    const distance = Math.abs(opponent.x - ai.x);
    const toward = opponent.x > ai.x ? 'right' : 'left';
    const away = toward === 'right' ? 'left' : 'right';
    if (ai.aiTimer <= 0) {
      ai.aiControls = emptyControls();
      ai.aiTimer = 0.14 + Math.random() * 0.22;
      const choice = Math.random();
      if (opponent.attack && distance < 180 && choice < 0.6) {
        ai.aiControls.block = true;
        ai.aiTimer = 0.4;
      } else if (ai.focus >= 50 && distance < 240 && choice < 0.4) {
        ai.aiControls.special = true;
      } else if (distance < 120) {
        if (choice < 0.55) ai.aiControls.light = true;
        else if (choice < 0.82) ai.aiControls.heavy = true;
        else ai.aiControls.block = true;
      } else if (distance < 190 && choice < 0.35) {
        ai.aiControls.heavy = true;
      } else if (distance > 400) {
        ai.aiControls[toward] = true;
      } else if (choice < 0.58) {
        ai.aiControls[toward] = true;
      } else if (choice < 0.78) {
        ai.aiControls[away] = true;
      } else {
        ai.aiControls.block = true;
      }
      if (choice > 0.94 && ai.grounded) ai.aiControls.jump = true;
    }
    const controls = ai.aiControls;
    if (!ai.attack && ai.hurtTime <= 0 && !controls.block) {
      if (distance > 145) controls[toward] = true;
      else {
        controls.left = false;
        controls.right = false;
      }
    }
    return controls;
  }

  function resolveCollision() {
    const dx = enemy.x - player.x;
    const minimum = 76;
    if (Math.abs(dx) < minimum) {
      const direction = dx >= 0 ? 1 : -1;
      const push = (minimum - Math.abs(dx)) / 2;
      player.x = clamp(player.x - direction * push, 70, W - 70);
      enemy.x = clamp(enemy.x + direction * push, 70, W - 70);
    }
  }

  function updateEffects(dt) {
    for (const particle of particles) {
      particle.life -= dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += particle.gravity * dt;
      particle.vx *= Math.max(0, 1 - 1.5 * dt);
    }
    particles = particles.filter((particle) => particle.life > 0);
    for (const slash of slashes) slash.life -= dt;
    slashes = slashes.filter((slash) => slash.life > 0);
    for (const floater of floaters) {
      floater.life -= dt;
      floater.y -= 45 * dt;
    }
    floaters = floaters.filter((floater) => floater.life > 0);
    for (const mote of ambient) {
      mote.x += mote.vx * dt;
      mote.y += mote.vy * dt;
      if (mote.x < -20 || mote.y < -20) {
        mote.x = W + 20;
        mote.y = H * (0.35 + Math.random() * 0.65);
      }
    }
    camera.shake = Math.max(0, camera.shake - dt * 48);
    camera.flash = Math.max(0, camera.flash - dt * 2.4);
  }

  function startRound() {
    player = new Fighter(350, 1, playerPalette, false);
    enemy = new Fighter(930, -1, enemyPalette, true);
    particles = [];
    slashes = [];
    floaters = [];
    roundTime = 99;
    introTimer = 1.25;
    hitStop = 0;
    slowMo = 0;
    roundEndTimer = 0;
    announcement = { text: `ROUND ${round}`, sub: 'BEST OF THREE', time: 1.25 };
    gameState = 'playing';
    updateHud();
  }

  function startGame() {
    initAudio();
    playerWins = 0;
    enemyWins = 0;
    round = 1;
    ui.startScreen.classList.add('hidden');
    ui.pauseScreen.classList.add('hidden');
    ui.resultScreen.classList.add('hidden');
    ui.hud.classList.remove('hidden');
    startRound();
  }

  function finishRound(winner) {
    if (gameState !== 'playing') return;
    if (winner === 'player') playerWins += 1;
    if (winner === 'enemy') enemyWins += 1;
    gameState = 'roundEnd';
    roundEndTimer = 2.4;
    const subtitle = winner === 'draw' ? 'DRAW ROUND' : winner === 'player' ? 'KAGE WINS' : 'RAIJIN WINS';
    announcement = { text: roundTime <= 0 ? 'TIME' : 'K.O.', sub: subtitle, time: 2.4 };
    playTone(winner === 'player' ? 520 : 110, 0.5, 'sawtooth', 0.07, winner === 'player' ? 780 : 55);
    updateHud();
  }

  function showResult() {
    gameState = 'over';
    const won = playerWins > enemyWins;
    ui.resultTitle.textContent = won ? 'VICTORY' : 'DEFEAT';
    ui.resultText.textContent = `KAGE ${playerWins} — ${enemyWins} RAIJIN`;
    ui.resultScreen.classList.remove('hidden');
  }

  function updateRoundEnd(dt) {
    updateEffects(dt);
    if (announcement.time > 0) announcement.time -= dt;
    roundEndTimer -= dt;
    if (roundEndTimer <= 0) {
      if (playerWins >= 2 || enemyWins >= 2) showResult();
      else {
        round += 1;
        startRound();
      }
    }
  }

  function updatePlaying(dt) {
    updateEffects(dt);
    if (introTimer > 0) {
      introTimer -= dt;
      if (introTimer <= 0) {
        announcement = { text: 'FIGHT!', sub: '', time: 0.75 };
        playTone(520, 0.15, 'square', 0.045, 720);
      }
      pressed.clear();
      return;
    }
    if (announcement.time > 0) announcement.time -= dt;
    roundTime = Math.max(0, roundTime - dt);
    if (roundTime <= 0) {
      const winner = player.health === enemy.health ? 'draw' : player.health > enemy.health ? 'player' : 'enemy';
      finishRound(winner);
      pressed.clear();
      return;
    }
    updateFighter(player, dt, enemy, getPlayerControls());
    const enemyControls = updateAI(enemy, player, dt);
    updateFighter(enemy, dt, player, enemyControls);
    clearPressedControls(enemyControls);
    resolveCollision();
    if (player.health <= 0 || enemy.health <= 0) {
      const winner = player.health <= 0 && enemy.health <= 0 ? 'draw' : enemy.health <= 0 ? 'player' : 'enemy';
      finishRound(winner);
    }
    pressed.clear();
  }

  function togglePause() {
    if (gameState === 'playing') {
      gameState = 'paused';
      ui.pauseScreen.classList.remove('hidden');
    } else if (gameState === 'paused') {
      gameState = 'playing';
      ui.pauseScreen.classList.add('hidden');
      lastFrame = performance.now();
    }
  }

  function updateHud() {
    ui.playerHealth.style.width = `${player.health}%`;
    ui.enemyHealth.style.width = `${enemy.health}%`;
    ui.playerFocus.textContent = `FOCUS ${Math.floor(player.focus)}`;
    ui.enemyFocus.textContent = `FOCUS ${Math.floor(enemy.focus)}`;
    ui.playerWins.textContent = String(playerWins);
    ui.enemyWins.textContent = String(enemyWins);
    ui.timer.textContent = String(Math.ceil(roundTime)).padStart(2, '0');
    ui.roundLabel.textContent = `ROUND ${round}`;
  }

  function drawMountainLayer(baseY, color, amplitude, offset) {
    ctx.beginPath();
    ctx.moveTo(-120, H);
    ctx.lineTo(-120, baseY);
    for (let x = -120; x <= W + 120; x += 70) {
      const y = baseY - Math.abs(Math.sin(x * 0.008 + offset)) * amplitude - Math.sin(x * 0.021 + offset) * amplitude * 0.25;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W + 120, H);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function drawTemple(x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#070b14';
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 3;
    for (let level = 0; level < 3; level += 1) {
      const width = 120 - level * 24;
      const roofY = -level * 58;
      ctx.fillRect(-width / 2, roofY - 38, width, 38);
      ctx.beginPath();
      ctx.moveTo(-width / 2 - 24, roofY - 38);
      ctx.quadraticCurveTo(0, roofY - 70, width / 2 + 24, roofY - 38);
      ctx.lineTo(width / 2 + 8, roofY - 30);
      ctx.lineTo(-width / 2 - 8, roofY - 30);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillRect(-5, -190, 10, 34);
    ctx.restore();
  }

  function drawBackground() {
    const parallax = ((player.x + enemy.x) / 2 - W / 2) * 0.035;
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#050816');
    sky.addColorStop(0.55, '#111a35');
    sky.addColorStop(1, '#3b1524');
    ctx.fillStyle = sky;
    ctx.fillRect(-60, -60, W + 120, H + 120);

    for (const star of stars) {
      const alpha = 0.25 + Math.sin(visualTime * 2 + star.phase) * 0.2;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#e0f2fe';
      ctx.fillRect(star.x, star.y, star.size, star.size);
    }
    ctx.globalAlpha = 1;

    const moonX = 1000 + parallax * 0.2;
    const moonY = 145;
    const moonGlow = ctx.createRadialGradient(moonX, moonY, 20, moonX, moonY, 150);
    moonGlow.addColorStop(0, 'rgba(254,243,199,0.55)');
    moonGlow.addColorStop(0.45, 'rgba(251,191,36,0.16)');
    moonGlow.addColorStop(1, 'rgba(251,191,36,0)');
    ctx.fillStyle = moonGlow;
    ctx.fillRect(moonX - 160, moonY - 160, 320, 320);
    ctx.fillStyle = '#fef3c7';
    ctx.beginPath();
    ctx.arc(moonX, moonY, 78, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(180,83,9,0.12)';
    ctx.beginPath();
    ctx.arc(moonX - 22, moonY - 12, 18, 0, Math.PI * 2);
    ctx.arc(moonX + 26, moonY + 22, 12, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = 'rgba(15,23,42,0.45)';
    for (let i = 0; i < 5; i += 1) {
      const cloudX = ((visualTime * (8 + i * 3) + i * 290) % (W + 500)) - 250;
      ctx.beginPath();
      ctx.ellipse(cloudX, 190 + i * 38, 190, 24, -0.08, 0, Math.PI * 2);
      ctx.fill();
    }

    drawMountainLayer(440, '#141c35', 120, 1.2 + parallax * 0.002);
    drawMountainLayer(520, '#0b1225', 150, 2.8 + parallax * 0.004);
    drawTemple(170 - parallax, 420, 0.85);
    drawTemple(1110 - parallax, 440, 1.05);
  }

  function drawGround() {
    const ground = ctx.createLinearGradient(0, FLOOR, 0, H);
    ground.addColorStop(0, '#111827');
    ground.addColorStop(1, '#03040a');
    ctx.fillStyle = ground;
    ctx.fillRect(0, FLOOR, W, H - FLOOR);
    ctx.strokeStyle = 'rgba(148,163,184,0.14)';
    ctx.lineWidth = 2;
    for (let i = 0; i <= 14; i += 1) {
      const x = (i / 14) * W;
      ctx.beginPath();
      ctx.moveTo(W / 2 + (x - W / 2) * 0.25, FLOOR);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let i = 0; i < 6; i += 1) {
      const y = FLOOR + i * i * 5 + i * 14;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(251,191,36,0.08)';
    ctx.beginPath();
    ctx.ellipse(930, 662, 150, 18, 0, 0, Math.PI * 2);
    ctx.ellipse(350, 680, 120, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(239,68,68,0.22)';
    ctx.beginPath();
    ctx.moveTo(0, FLOOR);
    ctx.lineTo(W, FLOOR);
    ctx.stroke();
  }

  function drawAmbient() {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const mote of ambient) {
      const alpha = 0.25 + Math.sin(visualTime * 3 + mote.phase) * 0.18;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = mote.phase > Math.PI ? '#fbbf24' : '#fb7185';
      ctx.beginPath();
      ctx.arc(mote.x, mote.y, mote.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawTrail(fighter) {
    for (const trail of fighter.trail) {
      ctx.save();
      ctx.globalAlpha = trail.life * 0.8;
      ctx.fillStyle = fighter.palette.accent;
      ctx.beginPath();
      ctx.ellipse(trail.x, trail.y - 82, 30, 82, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawFighter(fighter) {
    const speed = Math.abs(fighter.vx);
    const walk = fighter.grounded && speed > 20 ? Math.sin(fighter.walkCycle) * 18 : 0;
    const crouch = fighter.blocking ? 0.86 : 1;

    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(fighter.x, FLOOR + 10, 58, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(fighter.x, fighter.y);
    ctx.scale(fighter.facing, 1);
    if (fighter.ko) {
      ctx.translate(0, -18);
      ctx.rotate(-1.15);
    }
    ctx.scale(1, crouch);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 23;
    ctx.beginPath();
    ctx.moveTo(-12, -55);
    ctx.lineTo(-18 + walk, -25);
    ctx.lineTo(-30 + walk, 0);
    ctx.moveTo(12, -55);
    ctx.lineTo(20 - walk, -25);
    ctx.lineTo(30 - walk, 0);
    ctx.stroke();
    ctx.strokeStyle = fighter.palette.secondary;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-12, -52);
    ctx.lineTo(-18 + walk, -25);
    ctx.lineTo(-30 + walk, -2);
    ctx.moveTo(12, -52);
    ctx.lineTo(20 - walk, -25);
    ctx.lineTo(30 - walk, -2);
    ctx.stroke();

    if (fighter.isAI) {
      ctx.strokeStyle = '#020617';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.moveTo(-20, -62);
      ctx.bezierCurveTo(-72, -38, -96, -92, -62, -112);
      ctx.stroke();
      ctx.strokeStyle = fighter.palette.secondary;
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    ctx.strokeStyle = fighter.palette.scarf;
    ctx.lineWidth = 17;
    ctx.beginPath();
    ctx.moveTo(-12, -125);
    ctx.bezierCurveTo(-58, -142, -82 - speed * 0.08, -108 + Math.sin(visualTime * 8) * 10, -112 - speed * 0.12, -122);
    ctx.stroke();
    ctx.strokeStyle = fighter.palette.accent;
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.fillStyle = fighter.palette.primary;
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(-26, -120);
    ctx.lineTo(22, -124);
    ctx.lineTo(34, -62);
    ctx.lineTo(12, -42);
    ctx.lineTo(-22, -48);
    ctx.lineTo(-34, -82);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = fighter.palette.secondary;
    ctx.beginPath();
    ctx.moveTo(-20, -112);
    ctx.lineTo(18, -116);
    ctx.lineTo(24, -86);
    ctx.lineTo(-16, -82);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = fighter.palette.accent;
    ctx.fillRect(-28, -58, 58, 10);

    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 17;
    ctx.beginPath();
    ctx.moveTo(-18, -108);
    ctx.lineTo(-36, -82);
    ctx.lineTo(-24, -58);
    ctx.stroke();
    ctx.strokeStyle = fighter.palette.primary;
    ctx.lineWidth = 10;
    ctx.stroke();

    ctx.fillStyle = fighter.palette.primary;
    ctx.beginPath();
    ctx.arc(0, -148, 25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = fighter.palette.skin;
    ctx.fillRect(4, -154, 22, 12);
    ctx.strokeStyle = fighter.palette.eye;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(12, -150);
    ctx.lineTo(25, -150);
    ctx.stroke();

    ctx.fillStyle = fighter.palette.hair;
    ctx.beginPath();
    ctx.moveTo(-22, -160);
    ctx.lineTo(-38, -184);
    ctx.lineTo(-12, -174);
    ctx.lineTo(-4, -198);
    ctx.lineTo(8, -174);
    ctx.lineTo(30, -190);
    ctx.lineTo(24, -160);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = fighter.palette.accent;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(-24, -158);
    ctx.lineTo(24, -158);
    ctx.moveTo(-22, -158);
    ctx.quadraticCurveTo(-50, -170, -64, -150);
    ctx.stroke();

    let handX = 28;
    let handY = -82;
    let swordAngle = -0.65 + Math.sin(visualTime * 3) * 0.05;
    if (fighter.blocking) {
      handX = 20;
      handY = -110;
      swordAngle = -1.4;
    }
    if (fighter.attack) {
      const progress = clamp(fighter.attack.time / fighter.attack.duration, 0, 1);
      if (fighter.attack.type === 'light') swordAngle = lerp(-1.8, 1.1, progress);
      if (fighter.attack.type === 'heavy') swordAngle = lerp(-2.2, 1.4, progress);
      if (fighter.attack.type === 'special') swordAngle = lerp(-2.6, 1.8, progress);
      handX = 30 + Math.cos(swordAngle) * 20;
      handY = -95 + Math.sin(swordAngle) * 20;
    }

    const shoulderX = 16;
    const shoulderY = -108;
    const elbowX = (shoulderX + handX) / 2 + 10;
    const elbowY = (shoulderY + handY) / 2 + 8;
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 19;
    ctx.beginPath();
    ctx.moveTo(shoulderX, shoulderY);
    ctx.lineTo(elbowX, elbowY);
    ctx.lineTo(handX, handY);
    ctx.stroke();
    ctx.strokeStyle = fighter.palette.primary;
    ctx.lineWidth = 12;
    ctx.stroke();
    ctx.fillStyle = fighter.palette.skin;
    ctx.beginPath();
    ctx.arc(handX, handY, 7, 0, Math.PI * 2);
    ctx.fill();

    const bladeLength = fighter.attack && fighter.attack.type === 'special' ? 150 : 125;
    const bladeX = handX + Math.cos(swordAngle) * bladeLength;
    const bladeY = handY + Math.sin(swordAngle) * bladeLength;
    ctx.strokeStyle = '#020617';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(handX, handY);
    ctx.lineTo(bladeX, bladeY);
    ctx.stroke();
    ctx.strokeStyle = fighter.palette.blade;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.strokeStyle = fighter.palette.accent;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(handX - 8, handY - 8);
    ctx.lineTo(handX + 8, handY + 8);
    ctx.stroke();

    if (fighter.attack && fighter.attack.time >= fighter.attack.activeStart && fighter.attack.time <= fighter.attack.activeEnd + 0.08) {
      const attack = fighter.attack;
      const alpha = clamp(1 - (attack.time - attack.activeStart) / (attack.activeEnd - attack.activeStart + 0.08), 0, 1);
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = attack.type === 'special' ? '#f87171' : '#e2e8f0';
      ctx.lineWidth = attack.type === 'special' ? 14 : 8;
      ctx.beginPath();
      ctx.arc(20, -95, attack.range * 0.75, -1.4, 1.2);
      ctx.stroke();
      ctx.restore();
    }

    if (fighter.flash > 0) {
      ctx.globalAlpha = fighter.flash * 0.35;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.ellipse(0, -90, 45, 85, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawEffects() {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const slash of slashes) {
      const alpha = slash.life / slash.maxLife;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = slash.color;
      ctx.lineWidth = 8 * alpha + 2;
      ctx.beginPath();
      ctx.arc(slash.x, slash.y, slash.radius * (1.2 - alpha * 0.2), -1.2, 1.1);
      ctx.stroke();
    }
    for (const particle of particles) {
      const alpha = clamp(particle.life / particle.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      ctx.strokeStyle = particle.color;
      if (particle.shape === 'line') {
        ctx.lineWidth = particle.size * 0.6;
        ctx.beginPath();
        ctx.moveTo(particle.x, particle.y);
        ctx.lineTo(particle.x - particle.vx * 0.025, particle.y - particle.vy * 0.025);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '900 25px Inter, system-ui, sans-serif';
    for (const floater of floaters) {
      const alpha = clamp(floater.life / floater.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#020617';
      ctx.strokeText(floater.text, floater.x, floater.y);
      ctx.fillStyle = floater.color;
      ctx.fillText(floater.text, floater.x, floater.y);
    }
    ctx.restore();
  }

  function drawVignette() {
    const vignette = ctx.createRadialGradient(W / 2, H / 2, 220, W / 2, H / 2, 760);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.72)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);
  }

  function drawSpeedLines() {
    ctx.save();
    ctx.globalAlpha = clamp(slowMo, 0, 1) * 0.22;
    ctx.strokeStyle = '#fecaca';
    ctx.lineWidth = 3;
    for (let i = 0; i < 42; i += 1) {
      const angle = (i / 42) * Math.PI * 2 + visualTime * 0.3;
      const inner = 180 + (i % 5) * 35;
      const outer = 720;
      ctx.beginPath();
      ctx.moveTo(W / 2 + Math.cos(angle) * inner, H / 2 + Math.sin(angle) * inner);
      ctx.lineTo(W / 2 + Math.cos(angle) * outer, H / 2 + Math.sin(angle) * outer);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawAnnouncement() {
    const alpha = clamp(announcement.time * 2, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.shadowColor = '#ef4444';
    ctx.shadowBlur = 28;
    ctx.fillStyle = '#f8fafc';
    ctx.font = '950 76px Inter, system-ui, sans-serif';
    ctx.fillText(announcement.text, W / 2, H * 0.3);
    if (announcement.sub) {
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#fbbf24';
      ctx.font = '900 25px Inter, system-ui, sans-serif';
      ctx.fillText(announcement.sub, W / 2, H * 0.3 + 48);
    }
    ctx.restore();
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    const shakeX = (Math.random() - 0.5) * camera.shake;
    const shakeY = (Math.random() - 0.5) * camera.shake;
    ctx.translate(shakeX, shakeY);
    drawBackground();
    drawGround();
    drawAmbient();
    drawTrail(enemy);
    drawTrail(player);
    const fighters = [enemy, player].sort((a, b) => a.x - b.x);
    for (const fighter of fighters) drawFighter(fighter);
    drawEffects();
    ctx.restore();
    drawVignette();
    if (camera.flash > 0) {
      ctx.fillStyle = `rgba(${camera.flashColor},${camera.flash})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (slowMo > 0 && gameState === 'playing') drawSpeedLines();
    if (announcement.time > 0 && gameState !== 'menu') drawAnnouncement();
    updateHud();
  }

  function frame(now) {
    const dt = Math.min((now - lastFrame) / 1000, MAX_DT);
    lastFrame = now;
    visualTime += dt;
    if (gameState === 'playing') {
      if (hitStop > 0) {
        hitStop -= dt;
        updateEffects(dt * 0.15);
        pressed.clear();
      } else {
        const scale = slowMo > 0 ? 0.35 : 1;
        if (slowMo > 0) slowMo = Math.max(0, slowMo - dt);
        updatePlaying(dt * scale);
      }
    } else if (gameState === 'roundEnd') {
      updateRoundEnd(dt);
    } else if (gameState === 'menu') {
      updateEffects(dt);
    }
    render();
    requestAnimationFrame(frame);
  }

  const controlledKeys = new Set([
    'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyJ', 'KeyK', 'KeyL',
    'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space',
    'ShiftLeft', 'ShiftRight'
  ]);

  window.addEventListener('keydown', (event) => {
    if (controlledKeys.has(event.code) || event.code === 'Escape') event.preventDefault();
    if (event.code === 'Escape') {
      togglePause();
      return;
    }
    if ((gameState === 'menu' || gameState === 'over') && event.code === 'Enter') {
      startGame();
      return;
    }
    if (!event.repeat) pressed.add(event.code);
    keys.add(event.code);
  });

  window.addEventListener('keyup', (event) => {
    keys.delete(event.code);
  });

  window.addEventListener('blur', () => {
    keys.clear();
    pressed.clear();
    if (gameState === 'playing') togglePause();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && gameState === 'playing') togglePause();
  });

  ui.startButton.addEventListener('click', startGame);
  ui.resumeButton.addEventListener('click', togglePause);
  ui.restartButton.addEventListener('click', startGame);
  ui.pauseRestartButton.addEventListener('click', startGame);

  document.querySelectorAll('#touch-controls button').forEach((button) => {
    const code = button.dataset.code;
    const release = () => keys.delete(code);
    button.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      initAudio();
      keys.add(code);
      pressed.add(code);
      button.setPointerCapture(event.pointerId);
    });
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('lostpointercapture', release);
  });

  player = new Fighter(350, 1, playerPalette, false);
  enemy = new Fighter(930, -1, enemyPalette, true);
  requestAnimationFrame(frame);
})();
