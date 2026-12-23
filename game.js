/**
 * game.js
 * 『おろしたての白Tシャツ死守ゲーム』メインゲームエンジン
 */
(() => {
  const CFG = window.GAME_CONFIG;
  const sfx = window.sfx;

  // DOM要素
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");
  const shirtCanvas = document.getElementById("shirt-canvas");
  const shirtCtx = shirtCanvas.getContext("2d");

  const hudScore = document.getElementById("hud-score");
  const hudTime = document.getElementById("hud-time");
  const hudBest = document.getElementById("hud-best");
  const hudMult = document.getElementById("hud-multiplier");
  const comboBarFill = document.getElementById("combo-bar-fill");
  const btnMute = document.getElementById("btn-mute");

  const startOverlay = document.getElementById("start-overlay");
  const resultOverlay = document.getElementById("result-overlay");
  const btnStart = document.getElementById("btn-start");
  const btnRetry = document.getElementById("btn-retry");
  const btnShare = document.getElementById("btn-share");

  const resTitle = document.getElementById("result-title");
  const resScore = document.getElementById("res-score");
  const resTime = document.getElementById("res-time");
  const resGrazes = document.getElementById("res-grazes");
  const resCleaning = document.getElementById("res-cleaning");
  const stainCause = document.getElementById("stain-cause");

  // タッチボタン
  const btnLeft = document.getElementById("btn-left");
  const btnRight = document.getElementById("btn-right");
  const btnCrouch = document.getElementById("btn-crouch");
  const btnJump = document.getElementById("btn-jump");

  // ハイスコア読み込み
  const STORAGE_KEY = "white_shirt_best_score_v1";
  let bestScore = Number(localStorage.getItem(STORAGE_KEY) || 0);
  hudBest.textContent = bestScore.toLocaleString();

  // 入力状態（キーボードとタッチパッドを分離管理して干渉を防止）
  const kbState = { left: false, right: false, crouch: false };
  const crouchKeys = new Set();
  const padState = { left: false, right: false, crouch: false };
  const input = {
    left: false,
    right: false,
    crouch: false,
    jumpPressed: false,
    lastHoriz: 0, // 左右同時入力時、最後に押した方向を優先する
  };

  // スマホ画面ドラッグ移動の状態管理
  const dragState = {
    pointerId: null,
    lastClientX: 0,
    targetX: null,
  };

  function refreshCombinedInput() {
    input.left = kbState.left || padState.left;
    input.right = kbState.right || padState.right;
    input.crouch = kbState.crouch || padState.crouch;
    syncControlButtons();
  }

  function syncControlButtons() {
    const dragLeft = dragState.pointerId !== null && player && player.vx < -25;
    const dragRight = dragState.pointerId !== null && player && player.vx > 25;
    btnLeft.classList.toggle("pressed", input.left || dragLeft);
    btnRight.classList.toggle("pressed", input.right || dragRight);
    btnCrouch.classList.toggle("pressed", input.crouch);
  }

  function clearInputs() {
    kbState.left = false;
    kbState.right = false;
    kbState.crouch = false;
    crouchKeys.clear();
    padState.left = false;
    padState.right = false;
    padState.crouch = false;
    dragState.pointerId = null;
    dragState.targetX = null;
    input.jumpPressed = false;
    input.lastHoriz = 0;
    refreshCombinedInput();
    btnJump.classList.remove("pressed");
  }

  // デバッグ当たり判定表示（Hキーで切替可能）
  let showHitboxes = false;

  // ゲーム状態: 'title' | 'playing' | 'dying' | 'gameover'
  let state = "title";
  let lastTimestamp = performance.now();

  // ゲーム進行変数
  let score = 0;
  let survivalTime = 0;
  let multiplier = 1.0;
  let comboTimer = 0;
  let crotchGrazeCount = 0;
  let headGrazeCount = 0;

  let spawnTimer = 0.6;
  let slowMoTimer = 0;
  let shakeTimer = 0;
  let shakeIntensity = 0;
  let dyingTimer = 0;
  let resultUnlockTime = 0;

  // エンティティ配列
  let obstacles = [];
  let warnings = [];
  let particles = [];
  let popups = [];
  let speedLines = [];

  // 被弾シミ情報
  let fatalStain = null;

  // プレイヤー初期化
  const player = {
    x: CFG.STAGE.WIDTH / 2,
    y: CFG.STAGE.GROUND_Y,
    vx: 0,
    vy: 0,
    isJumping: false,
    isCrouching: false,
    wasCrouching: false,
    walkCycle: 0,
    facing: 1,
    shirtSparkleTimer: 0,
  };

  // ------------------------------------------------------------
  // 幾何・当たり判定ヘルパー
  // ------------------------------------------------------------

  // 点(px, py)と線分(x1, y1)-(x2, y2)の最短距離の2乗を返す
  function distToSegmentSq(px, py, x1, y1, x2, y2) {
    const l2 = (x2 - x1) ** 2 + (y2 - y1) ** 2;
    if (l2 === 0) return (px - x1) ** 2 + (py - y1) ** 2;
    let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
    t = Math.max(0, Math.min(1, t));
    const projX = x1 + t * (x2 - x1);
    const projY = y1 + t * (y2 - y1);
    return (px - projX) ** 2 + (py - projY) ** 2;
  }

  // 円(cx, cy, r)と矩形(rx, ry, rw, rh)の衝突判定
  function circleRectCollide(cx, cy, r, rx, ry, rw, rh) {
    const closestX = Math.max(rx, Math.min(cx, rx + rw));
    const closestY = Math.max(ry, Math.min(cy, ry + rh));
    const dx = cx - closestX;
    const dy = cy - closestY;
    return dx * dx + dy * dy <= r * r;
  }

  /**
   * 現在のプレイヤー姿勢から、各部位の当たり判定とグレイズ判定領域を算出する
   */
  function getPlayerMetrics() {
    const P = CFG.PLAYER;
    const x = player.x;
    const baseY = player.y;

    let legHeight = P.LEG_HEIGHT_STAND;
    let torsoHeight = P.TORSO_HEIGHT_STAND;
    let torsoWidth = P.TORSO_WIDTH;

    if (!player.isJumping && player.isCrouching) {
      legHeight = P.LEG_HEIGHT_CROUCH;
      torsoHeight = P.TORSO_HEIGHT_CROUCH;
      torsoWidth = P.TORSO_WIDTH + 6; // しゃがみ時は少し横に潰れる
    }

    const hipY = baseY - legHeight;
    const torsoTop = hipY - torsoHeight;
    const torsoRect = {
      x: x - torsoWidth / 2,
      y: torsoTop,
      w: torsoWidth,
      h: torsoHeight,
    };

    const headCenterOffset = !player.isJumping && player.isCrouching ? 12 : 16;
    const headVisY = torsoTop - headCenterOffset;
    const headCircle = {
      x: x,
      visY: headVisY,
      visR: P.HEAD_VISUAL_RADIUS ?? 17,
      // 当たり判定の中心は見た目より少し首寄り（+2px下）に置き、頭頂部のかすり死を防ぐ
      y: headVisY + 2,
      r: P.HEAD_RADIUS,
    };

    // 左右の足（描画用の座標 x1,y1-x2,y2 と、縮小した当たり判定用の座標 hx1,hy1-hx2,hy2）
    const makeLeg = (x1, y1, x2, y2) => {
      const ratio = P.LEG_HITBOX_LENGTH_RATIO ?? 0.65;
      const startOffset = 0.12;
      return {
        x1,
        y1,
        x2,
        y2,
        visR: P.LEG_VISUAL_THICKNESS ?? 8,
        hx1: x1 + (x2 - x1) * startOffset,
        hy1: y1 + (y2 - y1) * startOffset,
        hx2: x1 + (x2 - x1) * ratio,
        hy2: y1 + (y2 - y1) * ratio,
        r: P.LEG_THICKNESS,
      };
    };

    let leftLeg, rightLeg;
    if (player.isJumping) {
      // 大開脚ポーズ！股関節から左右へ大きく足を広げる
      leftLeg = makeLeg(x - 11, hipY - 2, x - P.SPLIT_LEG_SPREAD_X, hipY + P.SPLIT_LEG_DROP_Y);
      rightLeg = makeLeg(x + 11, hipY - 2, x + P.SPLIT_LEG_SPREAD_X, hipY + P.SPLIT_LEG_DROP_Y);
    } else if (player.isCrouching) {
      // しゃがみ足（ガニ股で低く踏ん張る）
      leftLeg = makeLeg(x - 10, hipY, x - 20, baseY);
      rightLeg = makeLeg(x + 10, hipY, x + 20, baseY);
    } else {
      // 立ち・歩行時の足
      const swing = Math.sin(player.walkCycle) * (Math.abs(player.vx) > 5 ? 8 : 0);
      leftLeg = makeLeg(x - 9, hipY, x - 11 + swing, baseY);
      rightLeg = makeLeg(x + 9, hipY, x + 11 - swing, baseY);
    }

    // グレイズ領域1: 開脚ジャンプ中の「股下スルー」空間
    let crotchGrazeRect = null;
    if (player.isJumping) {
      const cg = P.CROTCH_GRAZE_BOX;
      crotchGrazeRect = {
        x: x - cg.WIDTH / 2,
        y: hipY + cg.OFFSET_Y,
        w: cg.WIDTH,
        h: cg.HEIGHT,
      };
    }

    // グレイズ領域2: しゃがみ中の「頭上ギリギリ」空間
    let headGrazeRect = null;
    if (!player.isJumping && player.isCrouching) {
      const hg = P.HEAD_GRAZE_BOX;
      const headTop = headCircle.y - headCircle.r;
      headGrazeRect = {
        x: x - hg.WIDTH / 2,
        y: headTop - hg.HEIGHT + hg.OFFSET_Y,
        w: hg.WIDTH,
        h: hg.HEIGHT,
      };
    }

    return {
      hipY,
      torsoRect,
      headCircle,
      leftLeg,
      rightLeg,
      crotchGrazeRect,
      headGrazeRect,
    };
  }

  // ------------------------------------------------------------
  // ゲームリセット＆開始
  // ------------------------------------------------------------
  function resetGameState() {
    score = 0;
    survivalTime = 0;
    multiplier = 1.0;
    comboTimer = 0;
    crotchGrazeCount = 0;
    headGrazeCount = 0;

    spawnTimer = 0.04;
    slowMoTimer = 0;
    shakeTimer = 0;
    shakeIntensity = 0;
    dyingTimer = 0;
    fatalStain = null;

    obstacles = [];
    warnings = [];
    particles = [];
    popups = [];
    speedLines = [];

    player.x = CFG.STAGE.WIDTH / 2;
    player.y = CFG.STAGE.GROUND_Y;
    player.vx = 0;
    player.vy = 0;
    player.isJumping = false;
    player.isCrouching = false;
    player.wasCrouching = false;
    player.walkCycle = 0;

    dragState.pointerId = null;
    dragState.targetX = null;
    syncControlButtons();

    updateHUD();
  }

  function startGame() {
    if (state === "playing") return;
    // 最優先でオーバーレイを即座に消し、1フレーム目を即描画して体感ラグをゼロにする
    startOverlay.classList.remove("active");
    resultOverlay.classList.remove("active");
    state = "playing";
    resetGameState();
    lastTimestamp = performance.now();
    render();

    if (document.activeElement && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }
    window.focus();
    // warmup済みのAudioContextをユーザー操作イベント内で即resume（非同期Promiseなのでラグなし）
    sfx.init();
  }

  // ------------------------------------------------------------
  // 障害物（汁）の生成ロジック
  // ------------------------------------------------------------
  function getDifficultyProgress() {
    return Math.min(1, survivalTime / CFG.DIFFICULTY.RAMP_UP_SECONDS);
  }

  function pickObstacleSpec() {
    const list = [
      CFG.OBSTACLES.CURRY,
      CFG.OBSTACLES.MEAT_SAUCE,
      CFG.OBSTACLES.CHILI_SOY,
      CFG.OBSTACLES.HOT_OIL,
    ];
    // 序盤4秒は予告付きの油ハネを控えめにして基本3種を体感させる
    const pool = survivalTime < 4 ? list.slice(0, 3) : list;
    const totalWeight = pool.reduce((sum, item) => sum + item.weight, 0);
    let r = Math.random() * totalWeight;
    for (const item of pool) {
      r -= item.weight;
      if (r <= 0) return item;
    }
    return pool[0];
  }

  function randRange(min, max) {
    return min + Math.random() * (max - min);
  }

  function spawnObstacle(forcedSide = null) {
    const spec = pickObstacleSpec();
    const prog = getDifficultyProgress();
    const speedScale = 1 + prog * (CFG.DIFFICULTY.MAX_SPEED_MULTIPLIER - 1);

    // 1: 左から右へ, -1: 右から左へ
    const dir = forcedSide !== null ? forcedSide : Math.random() < 0.5 ? 1 : -1;
    const startX = dir === 1 ? -24 : CFG.STAGE.WIDTH + 24;

    if (spec.id === "curry") {
      // 1. カレーのルー：放物線を描いてプレイヤー付近を狙う
      const startY = randRange(190, 320);
      const speedX = randRange(spec.speedXMin, spec.speedXMax) * speedScale;
      const vx = dir * speedX;

      // プレイヤーの現在X座標付近に着弾するよう初速vyを逆算
      const targetX = Math.max(
        140,
        Math.min(CFG.STAGE.WIDTH - 140, player.x + randRange(-120, 120))
      );
      const targetY = CFG.STAGE.GROUND_Y - randRange(15, 70);
      const flightTime = Math.max(0.45, Math.abs(targetX - startX) / speedX);
      const vy = (targetY - startY - 0.5 * spec.gravity * flightTime * flightTime) / flightTime;

      obstacles.push({
        spec,
        x: startX,
        y: startY,
        vx,
        vy,
        gravity: spec.gravity,
        radius: spec.radius,
        dir,
        phase: Math.random() * Math.PI * 2,
        grazedCrotch: false,
        grazedHead: false,
        trail: [],
      });
    } else if (spec.id === "meat") {
      // 2. ミートソースの麺：低空を水平に高速飛来（開脚ジャンプ＆股下スルーのチャンス！）
      const y =
        CFG.STAGE.GROUND_Y -
        randRange(spec.heightFromGroundMin, spec.heightFromGroundMax);
      const speedX = randRange(spec.speedXMin, spec.speedXMax) * speedScale;
      obstacles.push({
        spec,
        x: startX,
        y,
        vx: dir * speedX,
        vy: 0,
        gravity: 0,
        radius: spec.radius,
        dir,
        phase: Math.random() * Math.PI * 2,
        grazedCrotch: false,
        grazedHead: false,
        trail: [],
      });
    } else if (spec.id === "chili") {
      // 3. ラー油・醤油の飛沫：顔〜胸の高さに一直線（しゃがみ回避＆ヒヤリハットのチャンス！）
      const y =
        CFG.STAGE.GROUND_Y -
        randRange(spec.heightFromGroundMin, spec.heightFromGroundMax);
      const speedX = randRange(spec.speedXMin, spec.speedXMax) * speedScale;
      obstacles.push({
        spec,
        x: startX,
        y,
        vx: dir * speedX,
        vy: 0,
        gravity: 0,
        radius: spec.radius,
        dir,
        phase: Math.random() * Math.PI * 2,
        grazedCrotch: false,
        grazedHead: false,
        trail: [],
      });
    } else if (spec.id === "oil") {
      // 4. 揚げ物の油ハネ：画面端に「!」予告マークを出してから超高速飛来
      const y =
        CFG.STAGE.GROUND_Y -
        randRange(spec.heightFromGroundMin, spec.heightFromGroundMax);
      const warnDur = Math.max(0.36, spec.warningDuration * (1 - prog * 0.25));
      warnings.push({
        spec,
        dir,
        y,
        timer: warnDur,
        maxTimer: warnDur,
        speedScale,
      });
      sfx.playWarning();
    }
  }

  // ------------------------------------------------------------
  // エフェクト生成
  // ------------------------------------------------------------
  function spawnParticles(x, y, colors, count, speedMax = 280, gravity = 500, sizeMax = 6) {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const spd = randRange(45, speedMax);
      particles.push({
        x,
        y,
        vx: Math.cos(angle) * spd,
        vy: Math.sin(angle) * spd - randRange(20, 90),
        gravity,
        size: randRange(2.5, sizeMax),
        color: colors[Math.floor(Math.random() * colors.length)],
        life: randRange(0.28, 0.62),
        maxLife: 0.62,
        sparkle: gravity < 200,
      });
    }
  }

  function triggerShake(duration, intensity) {
    shakeTimer = Math.max(shakeTimer, duration);
    shakeIntensity = Math.max(shakeIntensity, intensity);
  }

  function triggerGraze(type, obs) {
    const S = CFG.SCORING;
    if (type === "crotch") {
      obs.grazedCrotch = true;
      crotchGrazeCount++;
      multiplier = Math.min(S.MAX_MULTIPLIER, +(multiplier + S.CROTCH_MULT_ADD).toFixed(1));
      comboTimer = S.COMBO_HOLD_SEC;

      const pts = Math.round(S.CROTCH_GRAZE_BASE * multiplier);
      score += pts;

      slowMoTimer = S.SLOWMO_DURATION;
      triggerShake(0.2, 8);
      sfx.playCrotchGraze();

      // キラキラ・火花エフェクト＋集中線
      spawnParticles(
        player.x,
        obs.y,
        ["#ffd166", "#ffb703", "#ffffff", "#06d6a0", "#ff006e"],
        28,
        360,
        120,
        7
      );
      for (let i = 0; i < 14; i++) {
        speedLines.push({
          angle: (Math.PI * 2 * i) / 14 + randRange(-0.1, 0.1),
          life: 0.28,
          maxLife: 0.28,
        });
      }

      popups.push({
        x: player.x,
        y: player.y - 125,
        text: "神回避!!",
        subText: `股下スルー +${pts.toLocaleString()}`,
        color: "#ffb703",
        stroke: "#1b1d29",
        scale: 1.35,
        life: 0.95,
        maxLife: 0.95,
      });
    } else if (type === "head") {
      obs.grazedHead = true;
      headGrazeCount++;
      multiplier = Math.min(S.MAX_MULTIPLIER, +(multiplier + S.HEAD_MULT_ADD).toFixed(1));
      comboTimer = S.COMBO_HOLD_SEC;

      const pts = Math.round(S.HEAD_GRAZE_BASE * multiplier);
      score += pts;

      triggerShake(0.12, 4.5);
      sfx.playHeadGraze();

      spawnParticles(
        player.x,
        obs.y,
        ["#38bdf8", "#bae6fd", "#ffffff", "#fde047"],
        16,
        240,
        140,
        5.5
      );

      popups.push({
        x: player.x,
        y: player.y - 92,
        text: "ヒヤリハット!!",
        subText: `頭上ギリギリ +${pts.toLocaleString()}`,
        color: "#38bdf8",
        stroke: "#0f172a",
        scale: 1.08,
        life: 0.8,
        maxLife: 0.8,
      });
    }

    // HUDの倍率ポップ演出
    hudMult.classList.remove("pop");
    void hudMult.offsetWidth;
    hudMult.classList.add("pop");
    setTimeout(() => hudMult.classList.remove("pop"), 140);
  }

  // ------------------------------------------------------------
  // 被弾＆シミ記録＆リザルト遷移
  // ------------------------------------------------------------
  function handlePlayerHit(obs, hitPart, metrics) {
    state = "dying";
    dyingTimer = 0.58;
    slowMoTimer = 0;
    triggerShake(0.42, 14);
    sfx.playSplat();

    // 白Tシャツ上での相対シミ位置 (nx: -0.5〜0.5, ny: 0.0〜1.0) を計算
    const tr = metrics.torsoRect;
    let nx = (obs.x - (tr.x + tr.w / 2)) / tr.w;
    let ny = (obs.y - tr.y) / tr.h;

    // 頭や足に当たった場合も、飛び散った飛沫が白Tシャツの襟元や裾を直撃したとしてクランプ投影
    nx = Math.max(-0.42, Math.min(0.42, nx));
    ny = Math.max(0.08, Math.min(0.9, ny));

    // ランダムな飛沫形状シードを生成してステージ上＆リザルトTシャツで共通描画
    const blobs = [];
    const blobCount = 7 + Math.floor(Math.random() * 5);
    for (let i = 0; i < blobCount; i++) {
      const ang = (Math.PI * 2 * i) / blobCount + randRange(-0.3, 0.3);
      const dist = randRange(0.15, 0.95);
      blobs.push({
        dx: Math.cos(ang) * dist,
        dy: Math.sin(ang) * dist,
        r: randRange(0.25, 0.62),
      });
    }
    const drips = [
      { dx: randRange(-0.3, 0.3), len: randRange(0.5, 1.3), w: randRange(0.1, 0.18) },
      { dx: randRange(-0.4, 0.4), len: randRange(0.3, 0.9), w: randRange(0.08, 0.14) },
    ];

    fatalStain = {
      spec: obs.spec,
      hitPart,
      nx,
      ny,
      worldDx: obs.x - player.x,
      worldDy: obs.y - player.y,
      blobs,
      drips,
    };

    // 派手な飛沫パーティクル
    spawnParticles(
      obs.x,
      obs.y,
      [obs.spec.color, obs.spec.subColor, "#5c2c06"],
      34,
      340,
      720,
      8
    );

    popups.push({
      x: player.x,
      y: metrics.headCircle.y - 36,
      text: "あっ……！！",
      subText: `${obs.spec.name}が直撃！`,
      color: "#ef4444",
      stroke: "#ffffff",
      scale: 1.25,
      life: 0.9,
      maxLife: 0.9,
    });
  }

  function evaluateTitleAndFee() {
    const finalScore = Math.floor(score);
    let title = "クリーニング屋の常連";

    if (survivalTime < 3.5) {
      title = "着替えて3秒で帰宅";
    } else if (crotchGrazeCount >= 6 && crotchGrazeCount >= headGrazeCount * 1.3 && finalScore >= 5000) {
      title = crotchGrazeCount >= 12 ? "時空を裂く股下の魔術師" : "股下の魔術師";
    } else if (headGrazeCount >= 6 && headGrazeCount > crotchGrazeCount * 1.3 && finalScore >= 4000) {
      title = "前髪スレスレ土下座職人";
    } else if (finalScore >= 30000) {
      title = "奇跡の白T・人間国宝";
    } else if (finalScore >= 18000) {
      title = "汚れなき純白の守護神";
    } else if (finalScore >= 10000) {
      title = "商店街の白い稲妻";
    } else if (finalScore >= 4500) {
      title = "白T死守見習い";
    } else if (crotchGrazeCount === 0 && headGrazeCount === 0) {
      title = "無防備すぎる純白";
    }

    // 推定クリーニング代（汚れの種類＋勢いによるネタ算出）
    const baseFee = fatalStain ? fatalStain.spec.cleaningCost : 1800;
    const extraFee = Math.floor((survivalTime * 28 + (fatalStain ? Math.abs(fatalStain.nx) * 400 : 0)) / 10) * 10;
    const totalFee = baseFee + extraFee;

    return { title, totalFee };
  }

  function showGameOverScreen() {
    state = "gameover";
    resultUnlockTime = performance.now() + 260; // Space連打による誤スキップ防止用0.26秒ガード

    const finalScore = Math.floor(score);
    if (finalScore > bestScore) {
      bestScore = finalScore;
      localStorage.setItem(STORAGE_KEY, String(bestScore));
      hudBest.textContent = bestScore.toLocaleString();
    }

    const { title, totalFee } = evaluateTitleAndFee();

    resTitle.textContent = `称号：『${title}』`;
    resScore.textContent = finalScore.toLocaleString();
    resTime.textContent = `${survivalTime.toFixed(1)}秒`;
    resGrazes.textContent = `股下 ${crotchGrazeCount}回 / 頭上 ${headGrazeCount}回`;
    resCleaning.textContent =
      totalFee >= 4980
        ? `¥${totalFee.toLocaleString()}（新品買った方が安い）`
        : `¥${totalFee.toLocaleString()}`;
    stainCause.textContent = fatalStain
      ? `死因：${fatalStain.spec.name}`
      : "死因：謎のシミ";

    drawResultShirtPreview();
    resultOverlay.classList.add("active");

    // リザルト内容をシェアボタン用に保持
    btnShare.dataset.title = title;
    btnShare.dataset.score = String(finalScore);
    btnShare.dataset.time = survivalTime.toFixed(1);
    btnShare.dataset.cleaning = String(totalFee);
  }

  // リザルト画面の大きな白Tシャツ＋ベチャッと付いたシミを描画
  function drawResultShirtPreview() {
    const w = shirtCanvas.width;
    const h = shirtCanvas.height;
    shirtCtx.clearRect(0, 0, w, h);

    // 背景ドット
    shirtCtx.fillStyle = "#e2e8f0";
    shirtCtx.fillRect(0, 0, w, h);

    shirtCtx.save();
    shirtCtx.translate(w / 2, h / 2 + 6);

    // Tシャツのシルエットパス
    const drawShirtPath = () => {
      shirtCtx.beginPath();
      shirtCtx.moveTo(-24, -62); // 左首元
      shirtCtx.quadraticCurveTo(0, -48, 24, -62); // 襟ぐり
      shirtCtx.lineTo(52, -54); // 右肩
      shirtCtx.lineTo(74, -20); // 右袖外
      shirtCtx.lineTo(52, -6);  // 右袖下
      shirtCtx.lineTo(44, -22); // 右脇
      shirtCtx.lineTo(44, 58);  // 右裾
      shirtCtx.lineTo(-44, 58); // 左裾
      shirtCtx.lineTo(-44, -22);// 左脇
      shirtCtx.lineTo(-52, -6); // 左袖下
      shirtCtx.lineTo(-74, -20);// 左袖外
      shirtCtx.lineTo(-52, -54);// 左肩
      shirtCtx.closePath();
    };

    // ドロップシャドウ
    shirtCtx.save();
    shirtCtx.translate(4, 5);
    drawShirtPath();
    shirtCtx.fillStyle = "rgba(15, 23, 42, 0.16)";
    shirtCtx.fill();
    shirtCtx.restore();

    // 白T本体
    drawShirtPath();
    shirtCtx.fillStyle = "#ffffff";
    shirtCtx.fill();

    // Tシャツ内部にクリップしてシミを描画！
    if (fatalStain) {
      shirtCtx.save();
      drawShirtPath();
      shirtCtx.clip();

      const sx = fatalStain.nx * 84;
      const sy = -52 + fatalStain.ny * 104;
      const baseR = 22;

      // 垂れ（ドリップ）
      shirtCtx.fillStyle = fatalStain.spec.color;
      fatalStain.drips.forEach((d) => {
        const dx = sx + d.dx * baseR;
        const len = d.len * baseR * 1.4;
        const dw = d.w * baseR;
        shirtCtx.beginPath();
        if (shirtCtx.roundRect) {
          shirtCtx.roundRect(dx - dw / 2, sy, dw, len, dw / 2);
        } else {
          shirtCtx.rect(dx - dw / 2, sy, dw, len);
        }
        shirtCtx.fill();
      });

      // メインのベチャッとしたシミ塊
      shirtCtx.fillStyle = fatalStain.spec.color;
      shirtCtx.beginPath();
      shirtCtx.arc(sx, sy, baseR * 0.72, 0, Math.PI * 2);
      shirtCtx.fill();

      fatalStain.blobs.forEach((b) => {
        shirtCtx.beginPath();
        shirtCtx.arc(sx + b.dx * baseR, sy + b.dy * baseR, b.r * baseR, 0, Math.PI * 2);
        shirtCtx.fill();
      });

      // サブカラーのハイライト（麺や油の照り）
      shirtCtx.fillStyle = fatalStain.spec.subColor;
      shirtCtx.globalAlpha = 0.75;
      fatalStain.blobs.slice(0, 4).forEach((b) => {
        shirtCtx.beginPath();
        shirtCtx.arc(
          sx + b.dx * baseR * 0.6,
          sy + b.dy * baseR * 0.6,
          b.r * baseR * 0.45,
          0,
          Math.PI * 2
        );
        shirtCtx.fill();
      });

      // ミートソースの場合は麺が張り付いている小ネタ演出！
      if (fatalStain.spec.id === "meat") {
        shirtCtx.globalAlpha = 1;
        shirtCtx.strokeStyle = "#f4d35e";
        shirtCtx.lineWidth = 3.2;
        shirtCtx.lineCap = "round";
        shirtCtx.beginPath();
        shirtCtx.moveTo(sx - 18, sy - 6);
        shirtCtx.bezierCurveTo(sx - 6, sy + 14, sx + 8, sy - 12, sx + 19, sy + 10);
        shirtCtx.stroke();
      }

      shirtCtx.restore();
    }

    // 襟のリブ線＆輪郭線
    shirtCtx.beginPath();
    shirtCtx.moveTo(-27, -59);
    shirtCtx.quadraticCurveTo(0, -43, 27, -59);
    shirtCtx.strokeStyle = "#cbd5e1";
    shirtCtx.lineWidth = 2.5;
    shirtCtx.stroke();

    drawShirtPath();
    shirtCtx.strokeStyle = "#1b1d29";
    shirtCtx.lineWidth = 3.5;
    shirtCtx.lineJoin = "round";
    shirtCtx.stroke();

    // 悲しい新品値札タグ
    shirtCtx.fillStyle = "#ef4444";
    shirtCtx.strokeStyle = "#1b1d29";
    shirtCtx.lineWidth = 2;
    shirtCtx.beginPath();
    shirtCtx.moveTo(24, -58);
    shirtCtx.lineTo(40, -72);
    shirtCtx.stroke();
    shirtCtx.save();
    shirtCtx.translate(46, -74);
    shirtCtx.rotate(0.2);
    shirtCtx.fillRect(-14, -8, 28, 16);
    shirtCtx.strokeRect(-14, -8, 28, 16);
    shirtCtx.fillStyle = "#ffffff";
    shirtCtx.font = "900 8px sans-serif";
    shirtCtx.textAlign = "center";
    shirtCtx.textBaseline = "middle";
    shirtCtx.fillText("新品", 0, 0);
    shirtCtx.restore();

    shirtCtx.restore();
  }

  // ------------------------------------------------------------
  // メイン更新ループ (update)
  // ------------------------------------------------------------
  function update(rawDt) {
    // タブ非アクティブ復帰時の暴走防止
    const clampedDt = Math.min(0.05, rawDt);

    // 画面揺れタイマー減衰
    if (shakeTimer > 0) {
      shakeTimer = Math.max(0, shakeTimer - clampedDt);
    }

    if (state === "title" || state === "gameover") {
      player.shirtSparkleTimer += clampedDt;
      return;
    }

    if (state === "dying") {
      dyingTimer -= clampedDt;
      updateParticlesAndPopups(clampedDt * 0.6);
      if (dyingTimer <= 0) {
        showGameOverScreen();
      }
      return;
    }

    // スローモーション適用（股下スルー時のドラマチック演出！）
    let timeScale = 1.0;
    if (slowMoTimer > 0) {
      slowMoTimer = Math.max(0, slowMoTimer - clampedDt);
      timeScale = CFG.SCORING.SLOWMO_SCALE;
    }
    const dt = clampedDt * timeScale;

    // 生存時間＆基本スコア加算
    survivalTime += dt;
    score += CFG.SCORING.SURVIVAL_POINTS_PER_SEC * multiplier * dt;
    player.shirtSparkleTimer += dt;

    // コンボ倍率の維持・減衰
    if (multiplier > 1.0) {
      if (comboTimer > 0) {
        comboTimer = Math.max(0, comboTimer - dt);
      } else {
        multiplier = Math.max(1.0, multiplier - CFG.SCORING.COMBO_DECAY_PER_SEC * dt);
      }
    } else {
      comboTimer = 0;
    }

    // --- プレイヤー移動・アクション ---
    const P = CFG.PLAYER;
    let moveDir = 0;
    if (input.left && input.right) {
      moveDir = input.lastHoriz !== 0 ? input.lastHoriz : 0;
    } else if (input.left) {
      moveDir = -1;
    } else if (input.right) {
      moveDir = 1;
    }

    // しゃがみ中は移動速度を少し抑える（ボタン移動・ドラッグ移動ともに同じ最高速度）
    const crouchSpeedFactor = !player.isJumping && input.crouch ? 0.62 : 1.0;
    const maxSpeed = P.MOVE_SPEED * crouchSpeedFactor;
    const maxStep = maxSpeed * dt;

    let desiredDx = 0;
    if (moveDir !== 0) {
      desiredDx = moveDir * maxStep;
      // キー/ボタン入力中はドラッグ目標位置も現在地に追従させる
      if (dragState.pointerId !== null) {
        dragState.targetX = player.x + desiredDx;
      }
    } else if (dragState.pointerId !== null && dragState.targetX !== null) {
      const diff = dragState.targetX - player.x;
      if (Math.abs(diff) > 0.5) {
        desiredDx = Math.max(-maxStep, Math.min(maxStep, diff));
      }
    }

    const prevX = player.x;
    player.x = Math.max(46, Math.min(CFG.STAGE.WIDTH - 46, player.x + desiredDx));
    const actualDx = player.x - prevX;

    // 速度・向き・歩行アニメーション更新（ボタン移動と完全に同じ速度・歩調）
    player.vx = dt > 0 ? actualDx / dt : 0;
    if (Math.abs(actualDx) > 0.05 && maxStep > 0) {
      player.facing = actualDx > 0 ? 1 : -1;
      player.walkCycle += dt * 14 * Math.min(1, Math.abs(actualDx) / maxStep);
    } else if (moveDir !== 0) {
      player.facing = moveDir;
    }

    if (dragState.pointerId !== null) {
      syncControlButtons();
    }

    // しゃがみ状態更新
    player.isCrouching = !player.isJumping && input.crouch;
    if (player.isCrouching && !player.wasCrouching) {
      sfx.playCrouch();
    }
    player.wasCrouching = player.isCrouching;

    // 開脚ジャンプ開始
    if (input.jumpPressed && !player.isJumping) {
      player.vy = P.JUMP_VELOCITY;
      player.isJumping = true;
      player.isCrouching = false;
      sfx.playJump();
      // ジャンプ時の足元砂煙エフェクト
      spawnParticles(player.x, CFG.STAGE.GROUND_Y, ["#cbd5e1", "#ffffff"], 7, 130, 220, 4.5);
    }
    input.jumpPressed = false;

    // 重力＆急降下
    if (player.isJumping) {
      const gravMult = input.crouch && player.vy > -120 ? P.FAST_FALL_MULTIPLIER : 1.0;
      player.vy += P.GRAVITY * gravMult * dt;
      player.y += player.vy * dt;

      if (player.y >= CFG.STAGE.GROUND_Y) {
        player.y = CFG.STAGE.GROUND_Y;
        player.vy = 0;
        player.isJumping = false;
      }
    }

    // --- 障害物スポーン管理 ---
    const prog = getDifficultyProgress();
    const currentInterval =
      CFG.DIFFICULTY.INITIAL_SPAWN_INTERVAL -
      prog * (CFG.DIFFICULTY.INITIAL_SPAWN_INTERVAL - CFG.DIFFICULTY.MIN_SPAWN_INTERVAL);

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      const primarySide = Math.random() < 0.5 ? 1 : -1;
      spawnObstacle(primarySide);

      // 中盤以降、一定確率で反対側や別軌道の同時発射！
      if (survivalTime > CFG.DIFFICULTY.DOUBLE_SPAWN_START_SEC) {
        const doubleProg = Math.min(
          1,
          (survivalTime - CFG.DIFFICULTY.DOUBLE_SPAWN_START_SEC) / 45
        );
        if (Math.random() < doubleProg * CFG.DIFFICULTY.DOUBLE_SPAWN_MAX_CHANCE) {
          spawnObstacle(-primarySide);
        }
      }

      spawnTimer = currentInterval * randRange(0.82, 1.18);
    }

    // --- 油ハネ予告マーク更新 ---
    for (let i = warnings.length - 1; i >= 0; i--) {
      const w = warnings[i];
      w.timer -= dt;
      if (w.timer <= 0) {
        const speedX = randRange(w.spec.speedXMin, w.spec.speedXMax) * w.speedScale;
        obstacles.push({
          spec: w.spec,
          x: w.dir === 1 ? -14 : CFG.STAGE.WIDTH + 14,
          y: w.y,
          vx: w.dir * speedX,
          vy: 0,
          gravity: 0,
          radius: w.spec.radius,
          dir: w.dir,
          phase: 0,
          grazedCrotch: false,
          grazedHead: false,
          trail: [],
        });
        warnings.splice(i, 1);
      }
    }

    // --- 障害物の移動・当たり判定・グレイズ判定 ---
    const metrics = getPlayerMetrics();

    for (let i = obstacles.length - 1; i >= 0; i--) {
      const obs = obstacles[i];

      // 軌跡保存
      obs.trail.unshift({ x: obs.x, y: obs.y });
      if (obs.trail.length > 7) obs.trail.pop();

      obs.vy += obs.gravity * dt;
      obs.x += obs.vx * dt;
      obs.y += obs.vy * dt;
      obs.phase += dt * 16;

      // 地面に着弾した場合（カレー等）
      if (obs.y + obs.radius >= CFG.STAGE.GROUND_Y + 4) {
        spawnParticles(
          obs.x,
          CFG.STAGE.GROUND_Y,
          [obs.spec.color, obs.spec.subColor],
          8,
          140,
          550,
          4.5
        );
        obstacles.splice(i, 1);
        continue;
      }

      // 画面外消滅
      if (obs.x < -80 || obs.x > CFG.STAGE.WIDTH + 80 || obs.y > CFG.STAGE.HEIGHT + 60) {
        obstacles.splice(i, 1);
        continue;
      }

      // 1) 実体当たり判定（頭・白Tシャツ胴体・左足・右足）
      // 当たり判定は見た目の半径より1.5pxだけ甘めにして「ギリギリ避けた感」を気持ちよくする
      const hitR = Math.max(4, obs.radius - 1.5);

      // 胴体（白Tシャツ）
      if (
        circleRectCollide(
          obs.x,
          obs.y,
          hitR,
          metrics.torsoRect.x,
          metrics.torsoRect.y,
          metrics.torsoRect.w,
          metrics.torsoRect.h
        )
      ) {
        handlePlayerHit(obs, "torso", metrics);
        return;
      }

      // 頭
      const dxH = obs.x - metrics.headCircle.x;
      const dyH = obs.y - metrics.headCircle.y;
      if (dxH * dxH + dyH * dyH <= (hitR + metrics.headCircle.r) ** 2) {
        handlePlayerHit(obs, "head", metrics);
        return;
      }

      // 左足・右足（縮小カプセル線分判定 → 靴先・足首や股下空間には当たり判定がない！）
      const legRadSq = (hitR + metrics.leftLeg.r) ** 2;
      if (
        distToSegmentSq(
          obs.x,
          obs.y,
          metrics.leftLeg.hx1,
          metrics.leftLeg.hy1,
          metrics.leftLeg.hx2,
          metrics.leftLeg.hy2
        ) <= legRadSq
      ) {
        handlePlayerHit(obs, "leftLeg", metrics);
        return;
      }
      if (
        distToSegmentSq(
          obs.x,
          obs.y,
          metrics.rightLeg.hx1,
          metrics.rightLeg.hy1,
          metrics.rightLeg.hx2,
          metrics.rightLeg.hy2
        ) <= legRadSq
      ) {
        handlePlayerHit(obs, "rightLeg", metrics);
        return;
      }

      // 2) グレイズ判定（被弾していない場合のみチェック！）
      // 特大グレイズ：開脚ジャンプ中の股下スルー！
      if (!obs.grazedCrotch && metrics.crotchGrazeRect) {
        const cg = metrics.crotchGrazeRect;
        if (circleRectCollide(obs.x, obs.y, obs.radius + 2, cg.x, cg.y, cg.w, cg.h)) {
          triggerGraze("crotch", obs);
        }
      }

      // ヒヤリハット：しゃがみ中の頭上ギリギリ通過！
      if (!obs.grazedHead && metrics.headGrazeRect) {
        const hg = metrics.headGrazeRect;
        if (circleRectCollide(obs.x, obs.y, obs.radius + 2, hg.x, hg.y, hg.w, hg.h)) {
          triggerGraze("head", obs);
        }
      }
    }

    updateParticlesAndPopups(clampedDt);
    updateHUD();
  }

  function updateParticlesAndPopups(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = popups.length - 1; i >= 0; i--) {
      const pop = popups[i];
      pop.y -= 36 * dt;
      pop.life -= dt;
      if (pop.life <= 0) popups.splice(i, 1);
    }

    for (let i = speedLines.length - 1; i >= 0; i--) {
      speedLines[i].life -= dt;
      if (speedLines[i].life <= 0) speedLines.splice(i, 1);
    }
  }

  function updateHUD() {
    hudScore.textContent = Math.floor(score).toLocaleString();
    hudTime.textContent = `${survivalTime.toFixed(1)}s`;
    hudMult.textContent = `x${multiplier.toFixed(1)}`;

    if (multiplier > 1.0) {
      const pct = Math.max(8, (comboTimer / CFG.SCORING.COMBO_HOLD_SEC) * 100);
      comboBarFill.style.width = `${pct}%`;
    } else {
      comboBarFill.style.width = "0%";
    }
  }

  // ------------------------------------------------------------
  // 描画処理 (render)
  // ------------------------------------------------------------
  function render() {
    const W = CFG.STAGE.WIDTH;
    const H = CFG.STAGE.HEIGHT;
    const GY = CFG.STAGE.GROUND_Y;

    ctx.save();

    // 画面揺れオフセット
    if (shakeTimer > 0) {
      const mag = shakeIntensity * (shakeTimer / 0.42);
      ctx.translate(randRange(-mag, mag), randRange(-mag, mag));
    }

    // 1. 背景（危険なグルメ商店街）
    const skyGrad = ctx.createLinearGradient(0, 0, 0, GY);
    skyGrad.addColorStop(0, slowMoTimer > 0 ? "#fef3c7" : "#eaf4ff");
    skyGrad.addColorStop(1, slowMoTimer > 0 ? "#fde68a" : "#f8fafc");
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, W, H);

    drawBackgroundStalls(W, GY);

    // 地面・アスファルト
    ctx.fillStyle = "#cbd5e1";
    ctx.fillRect(0, GY, W, H - GY);
    ctx.fillStyle = "#94a3b8";
    ctx.fillRect(0, GY, W, 6);
    ctx.strokeStyle = "#1b1d29";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, GY);
    ctx.lineTo(W, GY);
    ctx.stroke();

    // スマホ画面ドラッグ中のガイド表示（アスファルト上）
    if (dragState.pointerId !== null && state === "playing") {
      ctx.save();
      const gyGuide = GY + 38;
      ctx.strokeStyle = "rgba(27, 29, 41, 0.35)";
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(Math.max(46, player.x - 95), gyGuide);
      ctx.lineTo(Math.min(W - 46, player.x + 95), gyGuide);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
      ctx.strokeStyle = "#1b1d29";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(player.x, gyGuide, 13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#1b1d29";
      ctx.font = "900 12px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("◀▶", player.x, gyGuide + 0.5);
      ctx.restore();
    }

    // スローモーション集中線エフェクト
    if (speedLines.length > 0) {
      ctx.save();
      ctx.translate(player.x, player.y - 60);
      speedLines.forEach((sl) => {
        const alpha = sl.life / sl.maxLife;
        ctx.strokeStyle = `rgba(255, 183, 3, ${alpha * 0.65})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(Math.cos(sl.angle) * 75, Math.sin(sl.angle) * 75);
        ctx.lineTo(Math.cos(sl.angle) * 520, Math.sin(sl.angle) * 520);
        ctx.stroke();
      });
      ctx.restore();
    }

    // 2. プレイヤー描画
    const metrics = getPlayerMetrics();
    drawPlayer(metrics);

    // 3. 油ハネ予告マーク（「!」）描画
    warnings.forEach((w) => {
      const blink = Math.sin((1 - w.timer / w.maxTimer) * Math.PI * 10) > -0.2;
      const wx = w.dir === 1 ? 30 : W - 30;

      // 弾道予告の薄い破線
      ctx.save();
      ctx.setLineDash([8, 8]);
      ctx.strokeStyle = "rgba(230, 57, 70, 0.32)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(wx, w.y);
      ctx.lineTo(w.dir === 1 ? W : 0, w.y);
      ctx.stroke();
      ctx.restore();

      if (blink) {
        ctx.save();
        ctx.translate(wx, w.y);
        ctx.fillStyle = "#ef4444";
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 17, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "#ffffff";
        ctx.font = "900 22px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("!", 0, 1);
        ctx.restore();
      }
    });

    // 4. 飛んでくる汁・障害物描画
    obstacles.forEach((obs) => drawObstacle(obs));

    // 5. パーティクル描画
    particles.forEach((p) => {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      if (p.sparkle) {
        // 十字キラキラ星
        ctx.translate(p.x, p.y);
        const s = p.size * 1.4;
        ctx.beginPath();
        ctx.moveTo(0, -s);
        ctx.lineTo(s * 0.3, -s * 0.3);
        ctx.lineTo(s, 0);
        ctx.lineTo(s * 0.3, s * 0.3);
        ctx.lineTo(0, s);
        ctx.lineTo(-s * 0.3, s * 0.3);
        ctx.lineTo(-s, 0);
        ctx.lineTo(-s * 0.3, -s * 0.3);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    // 6. ポップアップテキスト（「神回避!!」「ヒヤリハット!!」）描画
    popups.forEach((pop) => {
      const alpha = Math.min(1, (pop.life / pop.maxLife) * 1.6);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(pop.x, pop.y);
      ctx.scale(pop.scale, pop.scale);
      ctx.textAlign = "center";

      ctx.font = "900 26px 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', sans-serif";
      ctx.lineWidth = 6;
      ctx.strokeStyle = pop.stroke;
      ctx.lineJoin = "round";
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);

      if (pop.subText) {
        ctx.font = "900 13px 'Hiragino Kaku Gothic ProN', 'Noto Sans JP', sans-serif";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#1b1d29";
        ctx.strokeText(pop.subText, 0, 20);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(pop.subText, 0, 20);
      }
      ctx.restore();
    });

    // 7. デバッグ当たり判定オーバーレイ（Hキー押下時）
    if (showHitboxes) {
      drawDebugHitboxes(metrics);
    }

    ctx.restore();
  }

  function drawBackgroundStalls(W, GY) {
    const stalls = [
      { x: 35, w: 175, label: "激辛カレー本舗", awning: "#d97706" },
      { x: 255, w: 175, label: "洋麺屋ボロネーゼ", awning: "#dc2626" },
      { x: 475, w: 175, label: "中華・担々軒", awning: "#b91c1c" },
      { x: 690, w: 175, label: "揚げたて豚カツ亭", awning: "#ca8a04" },
    ];

    ctx.save();
    ctx.globalAlpha = 0.24;
    stalls.forEach((s) => {
      const h = 155;
      const top = GY - h;
      ctx.fillStyle = "#cbd5e1";
      ctx.fillRect(s.x, top, s.w, h);
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 2;
      ctx.strokeRect(s.x, top, s.w, h);

      // 暖簾・テント屋根
      ctx.fillStyle = s.awning;
      ctx.fillRect(s.x - 6, top, s.w + 12, 28);

      ctx.fillStyle = "#ffffff";
      ctx.font = "900 14px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(s.label, s.x + s.w / 2, top + 19);
    });
    ctx.restore();
  }

  function drawPlayer(m) {
    const x = player.x;
    const tr = m.torsoRect;
    const hc = m.headCircle;

    ctx.save();

    // 地面の影（ジャンプ高度に応じて小さくなる）
    const heightRatio = Math.max(
      0.35,
      1 - (CFG.STAGE.GROUND_Y - player.y) / 180
    );
    ctx.fillStyle = "rgba(15, 23, 42, 0.18)";
    ctx.beginPath();
    ctx.ellipse(x, CFG.STAGE.GROUND_Y + 2, 30 * heightRatio, 7 * heightRatio, 0, 0, Math.PI * 2);
    ctx.fill();

    // 開脚ジャンプ中、股下の「神回避ゾーン」をさりげないオーラで可視化
    if (player.isJumping && m.crotchGrazeRect && state === "playing") {
      const cg = m.crotchGrazeRect;
      ctx.save();
      ctx.strokeStyle = "rgba(245, 158, 11, 0.35)";
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, cg.y + cg.h * 0.42, cg.w * 0.44, 0, Math.PI);
      ctx.stroke();
      ctx.restore();
    }

    // --- 足（ジーパン風の紺色ライン＋スニーカー） ---
    const drawLimb = (leg) => {
      const vr = leg.visR ?? 8;
      ctx.lineCap = "round";
      ctx.strokeStyle = "#1b1d29";
      ctx.lineWidth = vr * 2 + 4;
      ctx.beginPath();
      ctx.moveTo(leg.x1, leg.y1);
      ctx.lineTo(leg.x2, leg.y2);
      ctx.stroke();

      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = vr * 2 - 1;
      ctx.beginPath();
      ctx.moveTo(leg.x1, leg.y1);
      ctx.lineTo(leg.x2, leg.y2);
      ctx.stroke();

      // 白スニーカー
      ctx.fillStyle = "#f8fafc";
      ctx.strokeStyle = "#1b1d29";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(leg.x2, leg.y2, 10, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    };

    drawLimb(m.leftLeg);
    drawLimb(m.rightLeg);

    // --- 腕（ポーズ連動） ---
    ctx.lineCap = "round";
    const shoulderY = tr.y + 10;
    let armLX, armLY, armRX, armRY;
    if (player.isJumping) {
      // 大開脚バンザイポーズ！
      armLX = x - 48;
      armLY = shoulderY - 22;
      armRX = x + 48;
      armRY = shoulderY - 22;
    } else if (player.isCrouching) {
      // 頭やTシャツを守るポーズ
      armLX = x - 32;
      armLY = shoulderY + 12;
      armRX = x + 32;
      armRY = shoulderY + 12;
    } else {
      const swing = Math.sin(player.walkCycle) * (Math.abs(player.vx) > 5 ? 10 : 2);
      armLX = x - 30;
      armLY = shoulderY + 24 - swing;
      armRX = x + 30;
      armRY = shoulderY + 24 + swing;
    }

    [
      [x - tr.w / 2 + 2, shoulderY, armLX, armLY],
      [x + tr.w / 2 - 2, shoulderY, armRX, armRY],
    ].forEach(([x1, y1, x2, y2]) => {
      ctx.strokeStyle = "#1b1d29";
      ctx.lineWidth = 11;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = "#ffe5d9";
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    });

    // --- おろしたての白Tシャツ（胴体＋半袖） ---
    const drawStageShirtPath = () => {
      const hw = tr.w / 2 + 3;
      const top = tr.y - 2;
      const bot = tr.y + tr.h + 2;
      const sleeveOut = hw + 13;
      const sleeveBottom = top + 20;

      ctx.beginPath();
      ctx.moveTo(x - 10, top);
      ctx.quadraticCurveTo(x, top + 6, x + 10, top);
      ctx.lineTo(x + hw, top + 2);
      ctx.lineTo(x + sleeveOut, top + 12);
      ctx.lineTo(x + hw + 3, sleeveBottom);
      ctx.lineTo(x + hw, top + 15);
      ctx.lineTo(x + hw, bot);
      ctx.lineTo(x - hw, bot);
      ctx.lineTo(x - hw, top + 15);
      ctx.lineTo(x - hw - 3, sleeveBottom);
      ctx.lineTo(x - sleeveOut, top + 12);
      ctx.lineTo(x - hw, top + 2);
      ctx.closePath();
    };

    drawStageShirtPath();
    ctx.fillStyle = "#ffffff";
    ctx.fill();

    // 被弾時はステージ上の白Tシャツの当たった座標にもそのままシミが残る！
    if (fatalStain) {
      ctx.save();
      drawStageShirtPath();
      ctx.clip();

      const sx = x + fatalStain.nx * tr.w;
      const sy = tr.y + fatalStain.ny * tr.h;
      const r = 12;

      ctx.fillStyle = fatalStain.spec.color;
      ctx.beginPath();
      ctx.arc(sx, sy, r * 0.85, 0, Math.PI * 2);
      ctx.fill();

      fatalStain.blobs.forEach((b) => {
        ctx.beginPath();
        ctx.arc(sx + b.dx * r, sy + b.dy * r, b.r * r, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    }

    drawStageShirtPath();
    ctx.strokeStyle = "#1b1d29";
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    ctx.stroke();

    // 新品の値札タグがヒラヒラ揺れる小ネタ
    const tagLag = -player.vx * 0.025;
    ctx.save();
    ctx.translate(x + tr.w / 2 + 2, tr.y + 8);
    ctx.rotate(-0.35 + tagLag * 0.04);
    ctx.strokeStyle = "#ef4444";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(10, -6);
    ctx.stroke();
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(9, -11, 13, 9);
    ctx.strokeStyle = "#1b1d29";
    ctx.strokeRect(9, -11, 13, 9);
    ctx.restore();

    // 新品キラキラマーク（無傷中のみ）
    if (!fatalStain) {
      const sp = Math.sin(player.shirtSparkleTimer * 6);
      if (sp > 0.2) {
        ctx.fillStyle = "#fbbf24";
        const kx = x - tr.w / 2 - 7;
        const ky = tr.y + 12;
        const ks = 5 * sp;
        ctx.beginPath();
        ctx.moveTo(kx, ky - ks);
        ctx.lineTo(kx + ks * 0.3, ky - ks * 0.3);
        ctx.lineTo(kx + ks, ky);
        ctx.lineTo(kx + ks * 0.3, ky + ks * 0.3);
        ctx.lineTo(kx, ky + ks);
        ctx.lineTo(kx - ks * 0.3, ky + ks * 0.3);
        ctx.lineTo(kx - ks, ky);
        ctx.lineTo(kx - ks * 0.3, ky - ks * 0.3);
        ctx.closePath();
        ctx.fill();
      }
    }

    // --- 頭（ゆるキャラ風の丸顔＆表情：描画は visY / visR を使用） ---
    const hvy = hc.visY ?? hc.y;
    const hvr = hc.visR ?? 17;
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#1b1d29";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(hc.x, hvy, hvr + 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 表情の切り替え
    ctx.fillStyle = "#1b1d29";
    ctx.strokeStyle = "#1b1d29";
    if (state === "dying" || state === "gameover") {
      // 絶望顔（ガーン！！）
      ctx.fillStyle = "#93c5fd";
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.arc(hc.x, hvy - 4, hvr, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;

      // 見開いた白目
      [-6, 6].forEach((ox) => {
        ctx.fillStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(hc.x + ox, hvy - 3, 4.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#1b1d29";
        ctx.beginPath();
        ctx.arc(hc.x + ox, hvy - 2, 1.5, 0, Math.PI * 2);
        ctx.fill();
      });
      // 絶望の開いた口
      ctx.fillStyle = "#ef4444";
      ctx.beginPath();
      ctx.ellipse(hc.x, hvy + 7, 4.5, 6, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (player.isJumping) {
      // 大開脚の気合顔（キリッ！）
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(hc.x - 9, hvy - 6);
      ctx.lineTo(hc.x - 3, hvy - 3);
      ctx.moveTo(hc.x + 9, hvy - 6);
      ctx.lineTo(hc.x + 3, hvy - 3);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(hc.x - 6, hvy - 1, 2.3, 0, Math.PI * 2);
      ctx.arc(hc.x + 6, hvy - 1, 2.3, 0, Math.PI * 2);
      ctx.fill();

      ctx.beginPath();
      ctx.arc(hc.x, hvy + 6, 3.5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (player.isCrouching) {
      // しゃがみ必死顔（＞ ＜;）
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(hc.x - 9, hvy - 5);
      ctx.lineTo(hc.x - 4, hvy - 2);
      ctx.lineTo(hc.x - 9, hvy + 1);

      ctx.moveTo(hc.x + 9, hvy - 5);
      ctx.lineTo(hc.x + 4, hvy - 2);
      ctx.lineTo(hc.x + 9, hvy + 1);
      ctx.stroke();

      // 冷や汗
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.ellipse(hc.x + 13, hvy - 6, 2.5, 4.5, 0.2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // 通常ドヤ顔
      const look = player.facing * 1.5;
      ctx.beginPath();
      ctx.arc(hc.x - 6 + look, hvy - 2, 2.4, 0, Math.PI * 2);
      ctx.arc(hc.x + 6 + look, hvy - 2, 2.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(hc.x + look, hvy + 3, 4.5, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawObstacle(obs) {
    ctx.save();

    // 残像トレイル
    obs.trail.forEach((pt, idx) => {
      const alpha = (1 - idx / obs.trail.length) * 0.35;
      const r = obs.radius * (1 - idx / (obs.trail.length + 2));
      ctx.fillStyle = obs.spec.color;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;

    ctx.translate(obs.x, obs.y);

    if (obs.spec.id === "curry") {
      // カレーのルー：ゴツゴツした濃厚な茶色い塊
      ctx.rotate(obs.phase * 0.35);
      ctx.fillStyle = obs.spec.color;
      ctx.strokeStyle = "#3d1c02";
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8;
        const rr = obs.radius * (i % 2 === 0 ? 1.12 : 0.88);
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // 具材のニンジン・じゃがいも片っぽいハイライト
      ctx.fillStyle = "#ea580c";
      ctx.fillRect(-4, -4, 5, 5);
    } else if (obs.spec.id === "meat") {
      // ミートソースの麺：うねるスパゲッティ＋赤いソース塊
      ctx.strokeStyle = "#fde047";
      ctx.lineWidth = 4.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      for (let x = -24; x <= 10; x += 4) {
        const rx = -obs.dir * x;
        const ry = Math.sin(obs.phase + x * 0.32) * 6;
        if (x === -24) ctx.moveTo(rx, ry);
        else ctx.lineTo(rx, ry);
      }
      ctx.stroke();

      ctx.fillStyle = obs.spec.color;
      ctx.strokeStyle = "#6b0504";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, obs.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else if (obs.spec.id === "chili") {
      // ラー油・醤油の飛沫：鋭いティアドロップ形状
      const angle = Math.atan2(obs.vy, obs.vx);
      ctx.rotate(angle);
      ctx.fillStyle = obs.spec.color;
      ctx.strokeStyle = obs.spec.subColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, obs.radius, -Math.PI / 2, Math.PI / 2);
      ctx.lineTo(-obs.radius * 2.4, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // ツヤ
      ctx.fillStyle = "#ffccd5";
      ctx.beginPath();
      ctx.arc(2, -3, 2.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (obs.spec.id === "oil") {
      // 揚げ物の油ハネ：黄金色の高速飛沫
      ctx.fillStyle = obs.spec.color;
      ctx.strokeStyle = "#92400e";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, obs.radius * 1.6, obs.radius * 0.9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = obs.spec.subColor;
      ctx.beginPath();
      ctx.arc(2, -2, obs.radius * 0.45, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  function drawDebugHitboxes(m) {
    ctx.save();
    // 実体当たり判定（赤）
    ctx.strokeStyle = "rgba(239, 68, 68, 0.9)";
    ctx.lineWidth = 2;
    ctx.strokeRect(m.torsoRect.x, m.torsoRect.y, m.torsoRect.w, m.torsoRect.h);

    ctx.beginPath();
    ctx.arc(m.headCircle.x, m.headCircle.y, m.headCircle.r, 0, Math.PI * 2);
    ctx.stroke();

    [m.leftLeg, m.rightLeg].forEach((leg) => {
      ctx.lineWidth = Math.max(2, leg.r * 2);
      ctx.strokeStyle = "rgba(239, 68, 68, 0.75)";
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(leg.hx1, leg.hy1);
      ctx.lineTo(leg.hx2, leg.hy2);
      ctx.stroke();
    });

    // 股下スルー判定（金・緑）
    if (m.crotchGrazeRect) {
      const c = m.crotchGrazeRect;
      ctx.fillStyle = "rgba(16, 185, 129, 0.25)";
      ctx.strokeStyle = "#10b981";
      ctx.lineWidth = 2;
      ctx.fillRect(c.x, c.y, c.w, c.h);
      ctx.strokeRect(c.x, c.y, c.w, c.h);
    }

    // 頭上ヒヤリ判定（水色）
    if (m.headGrazeRect) {
      const h = m.headGrazeRect;
      ctx.fillStyle = "rgba(56, 189, 248, 0.25)";
      ctx.strokeStyle = "#0284c7";
      ctx.lineWidth = 2;
      ctx.fillRect(h.x, h.y, h.w, h.h);
      ctx.strokeRect(h.x, h.y, h.w, h.h);
    }
    ctx.restore();
  }

  // ------------------------------------------------------------
  // イベントリスナー（PCキーボード＆スマホタップ＆ボタン類）
  // ------------------------------------------------------------
  function getActionFromKeyEvent(e) {
    const code = e.code || "";
    const key = (e.key || "").toLowerCase();

    // 左移動: Aキー または ←キー（US/JIS配列・かな入力・カスタム配列両対応）
    if (code === "ArrowLeft" || code === "KeyA" || key === "a" || key === "arrowleft" || key === "ち") {
      return "left";
    }
    // 右移動: Dキー または →キー
    if (code === "ArrowRight" || code === "KeyD" || key === "d" || key === "arrowright" || key === "し") {
      return "right";
    }
      // しゃがみ: Xキー / ↓キー / 隠し操作としてControlキー
      if (
        code === "ArrowDown" ||
        code === "KeyX" ||
        code === "ControlLeft" ||
        code === "ControlRight" ||
        key === "x" ||
        key === "arrowdown" ||
        key === "control" ||
        key === "さ"
      ) {
        return "crouch";
      }
      // 開脚ジャンプ: Wキー / ↑キー / Spaceキー
      if (
        code === "ArrowUp" ||
        code === "KeyW" ||
        code === "Space" ||
        key === "w" ||
        key === "arrowup" ||
        key === " " ||
        key === "て"
      ) {
        return "jump";
      }
      return null;
    }

    function handleKeyDown(e) {
      // ブラウザショートカット（Cmd+R等）は邪魔しない（※Ctrlは隠ししゃがみ操作のため許可）
      if (e.metaKey || e.altKey) return;

      const code = e.code || "";
      const key = (e.key || "").toLowerCase();

      // Ctrl+R（Windows等のリロード）やCtrl+C等は邪魔しない
      if (e.ctrlKey && code !== "ControlLeft" && code !== "ControlRight" && key !== "control") {
        const act = getActionFromKeyEvent(e);
        if (!act) return;
      }

      if (code === "KeyH" || key === "h") {
        showHitboxes = !showHitboxes;
        return;
      }

      // タイトル画面またはリザルト画面での即スタート・即リトライ
      if (state === "title") {
        if (code === "Space" || code === "Enter" || key === " " || key === "enter") {
          e.preventDefault();
          startGame();
          return;
        }
      } else if (state === "gameover") {
        if (
          (code === "Space" || code === "Enter" || key === " " || key === "enter") &&
          performance.now() >= resultUnlockTime
        ) {
          e.preventDefault();
          startGame();
          return;
        }
      }

      const action = getActionFromKeyEvent(e);
      if (!action) return;

      // ページスクロールやブラウザ内検索、ボタンへの誤発火を防止
      e.preventDefault();

      if (action === "left") {
        kbState.left = true;
        input.lastHoriz = -1;
        refreshCombinedInput();
      } else if (action === "right") {
        kbState.right = true;
        input.lastHoriz = 1;
        refreshCombinedInput();
      } else if (action === "crouch") {
        crouchKeys.add(code || key);
        kbState.crouch = true;
        refreshCombinedInput();
      } else if (action === "jump") {
        btnJump.classList.add("pressed");
        if (!e.repeat) {
          input.jumpPressed = true;
        }
      }
    }

    function handleKeyUp(e) {
      const action = getActionFromKeyEvent(e);
      if (!action) return;

      const code = e.code || "";
      const key = (e.key || "").toLowerCase();

      if (action === "left") {
        kbState.left = false;
        if (kbState.right || padState.right) input.lastHoriz = 1;
        refreshCombinedInput();
      } else if (action === "right") {
        kbState.right = false;
        if (kbState.left || padState.left) input.lastHoriz = -1;
        refreshCombinedInput();
      } else if (action === "crouch") {
        crouchKeys.delete(code || key);
        if (!e.ctrlKey) {
          crouchKeys.delete("ControlLeft");
          crouchKeys.delete("ControlRight");
          crouchKeys.delete("control");
        }
        kbState.crouch = crouchKeys.size > 0;
        refreshCombinedInput();
      } else if (action === "jump") {
        btnJump.classList.remove("pressed");
      }
    }

    window.addEventListener("keydown", handleKeyDown, { passive: false });
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", clearInputs);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) clearInputs();
    });

    // --- スマホ画面（キャンバス）での左右ドラッグ移動 ---
    function getCanvasStageScaleX() {
      if (typeof canvas.getBoundingClientRect !== "function") return 1;
      const rect = canvas.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return 1;
      // object-fit: contain による余白を考慮した実表示ステージ横幅
      const renderedStageW = Math.min(
        rect.width,
        rect.height * (CFG.STAGE.WIDTH / CFG.STAGE.HEIGHT)
      );
      return CFG.STAGE.WIDTH / Math.max(1, renderedStageW);
    }

    canvas.addEventListener("pointerdown", (e) => {
      if (document.activeElement && typeof document.activeElement.blur === "function") {
        document.activeElement.blur();
      }
      window.focus();
      sfx.init();

      // プレイ中、まだドラッグ指がなければこの指で左右ドラッグ開始（もう片方の指でジャンプ等が可能）
      if (state === "playing" && dragState.pointerId === null) {
        e.preventDefault();
        dragState.pointerId = e.pointerId;
        dragState.lastClientX = e.clientX;
        dragState.targetX = player.x;
        if (typeof canvas.setPointerCapture === "function") {
          try {
            canvas.setPointerCapture(e.pointerId);
          } catch (_) { }
        }
      }
    });

    canvas.addEventListener("pointermove", (e) => {
      if (dragState.pointerId === null || e.pointerId !== dragState.pointerId) return;
      if (state !== "playing") return;
      e.preventDefault();

      const dxClient = e.clientX - dragState.lastClientX;
      dragState.lastClientX = e.clientX;

      const sensitivity = CFG.PLAYER.DRAG_SENSITIVITY || 1.0;
      const dxStage = dxClient * getCanvasStageScaleX() * sensitivity;
      if (Math.abs(dxStage) < 0.01) return;

      const curTarget = dragState.targetX ?? player.x;
      // 進行方向と逆向きに指を切り返した瞬間は、溜まっていた目標距離をリセットして即座に反転させる
      if ((dxStage > 0.5 && curTarget < player.x) || (dxStage < -0.5 && curTarget > player.x)) {
        dragState.targetX = player.x + dxStage;
      } else {
        dragState.targetX = curTarget + dxStage;
      }
      dragState.targetX = Math.max(46, Math.min(CFG.STAGE.WIDTH - 46, dragState.targetX));
    });

    function endCanvasDrag(e) {
      if (dragState.pointerId === null || e.pointerId !== dragState.pointerId) return;
      dragState.pointerId = null;
      dragState.targetX = null;
      syncControlButtons();
    }

    canvas.addEventListener("pointerup", endCanvasDrag);
    canvas.addEventListener("pointercancel", endCanvasDrag);

    // --- 下部ボタンのバインド（左右ボタン上での指スライド切り替えにも対応！） ---
    const dpadWrap = btnLeft.parentElement;
    if (dpadWrap) {
      let dpadPointerId = null;

      const updateDpadDirection = (clientX) => {
        if (typeof dpadWrap.getBoundingClientRect !== "function") return;
        const rect = dpadWrap.getBoundingClientRect();
        const midX = rect.left + rect.width / 2;
        if (clientX < midX) {
          padState.left = true;
          padState.right = false;
          input.lastHoriz = -1;
        } else {
          padState.left = false;
          padState.right = true;
          input.lastHoriz = 1;
        }
        refreshCombinedInput();
      };

      dpadWrap.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        sfx.init();
        dpadPointerId = e.pointerId;
        if (typeof dpadWrap.setPointerCapture === "function") {
          try {
            dpadWrap.setPointerCapture(e.pointerId);
          } catch (_) { }
        }
        updateDpadDirection(e.clientX);
      });

      dpadWrap.addEventListener("pointermove", (e) => {
        if (dpadPointerId === null || e.pointerId !== dpadPointerId) return;
        e.preventDefault();
        updateDpadDirection(e.clientX);
      });

      const endDpad = (e) => {
        if (dpadPointerId === null || e.pointerId !== dpadPointerId) return;
        dpadPointerId = null;
        padState.left = false;
        padState.right = false;
        refreshCombinedInput();
      };

      dpadWrap.addEventListener("pointerup", endDpad);
      dpadWrap.addEventListener("pointercancel", endDpad);
    } else {
      // フォールバック
      bindHoldButton(btnLeft, "left");
      bindHoldButton(btnRight, "right");
    }

    function bindHoldButton(btn, keyName) {
      let activePointerId = null;

      const activate = (e) => {
        e.preventDefault();
        activePointerId = e.pointerId;
        sfx.init();
        padState[keyName] = true;
        if (keyName === "left") input.lastHoriz = -1;
        if (keyName === "right") input.lastHoriz = 1;
        refreshCombinedInput();
      };
      const deactivate = (e) => {
        if (activePointerId === null || e.pointerId !== activePointerId) return;
        e.preventDefault();
        activePointerId = null;
        padState[keyName] = false;
        refreshCombinedInput();
      };

      btn.addEventListener("pointerdown", activate);
      btn.addEventListener("pointerup", deactivate);
      btn.addEventListener("pointercancel", deactivate);
      btn.addEventListener("pointerleave", deactivate);
    }

    bindHoldButton(btnCrouch, "crouch");

    btnJump.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      sfx.init();
      btnJump.classList.add("pressed");
      if (state === "playing") {
        input.jumpPressed = true;
      }
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach((ev) => {
      btnJump.addEventListener(ev, () => btnJump.classList.remove("pressed"));
    });

    // スタート・即リトライ（clickの指離し待ちを無くし、押した瞬間のpointerdownで即開始！）
    function bindInstantStart(btn) {
      btn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        startGame();
      });
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        startGame();
      });
    }
    bindInstantStart(btnStart);
    bindInstantStart(btnRetry);

    btnMute.addEventListener("click", () => {
      const muted = sfx.toggleMute();
      btnMute.textContent = muted ? "🔇" : "🔊";
      btnMute.blur();
    });

  // --- Xシェア用URLの事前短縮処理（クリック時のポップアップブロック防止のため事前に非同期取得＆キャッシュ） ---
  function getTargetPublicUrl() {
    const shareCfg = CFG.SHARE || {};
    if (shareCfg.CUSTOM_SHORT_URL) return shareCfg.CUSTOM_SHORT_URL;

    const loc = window.location || {};
    const proto = loc.protocol || "";
    const host = loc.hostname || "";
    const isLocal =
      !proto.startsWith("http") ||
      host === "localhost" ||
      host === "127.0.0.1" ||
      host === "[::1]" ||
      host.startsWith("192.168.");

    if (isLocal) {
      return shareCfg.FALLBACK_PUBLIC_URL || "";
    }

    const rawHref = loc.href || "";
    return rawHref.split("#")[0].split("?")[0].replace(/\/index\.html$/i, "/");
  }

  let resolvedShareUrl = getTargetPublicUrl();

  function shortenUrlViaIsGdJsonp(longUrl) {
    return new Promise((resolve, reject) => {
      if (!document.body || typeof document.createElement !== "function") {
        reject(new Error("No DOM"));
        return;
      }
      const cbName = "__whiteShirtShortCb_" + Math.floor(Math.random() * 1e9);
      const script = document.createElement("script");
      const cleanup = () => {
        try {
          delete window[cbName];
        } catch (_) {
          window[cbName] = undefined;
        }
        if (script.parentNode) script.parentNode.removeChild(script);
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error("Timeout"));
      }, 4500);

      window[cbName] = (data) => {
        clearTimeout(timer);
        cleanup();
        if (data && typeof data.shorturl === "string") {
          resolve(data.shorturl);
        } else {
          reject(new Error("Invalid response"));
        }
      };
      script.onerror = () => {
        clearTimeout(timer);
        cleanup();
        reject(new Error("Script error"));
      };
      script.src =
        "https://is.gd/create.php?format=json&callback=" +
        cbName +
        "&url=" +
        encodeURIComponent(longUrl);
      document.body.appendChild(script);
    });
  }

  async function prepareShortShareUrl() {
    const shareCfg = CFG.SHARE || {};
    if (shareCfg.CUSTOM_SHORT_URL) {
      resolvedShareUrl = shareCfg.CUSTOM_SHORT_URL;
      return;
    }

    const longUrl = getTargetPublicUrl();
    if (!longUrl) return;

    const cacheKey = "white_shirt_short_url_v1:" + longUrl;
    const cached = localStorage.getItem(cacheKey);
    if (cached && cached.startsWith("http")) {
      resolvedShareUrl = cached;
      return;
    }

    // 1. CORS対応・APIキー不要の spoo.me で短縮を試行
    if (typeof fetch === "function") {
      try {
        const res = await fetch("https://spoo.me/", {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Accept: "application/json",
          },
          body: "url=" + encodeURIComponent(longUrl),
        });
        if (res.ok) {
          const data = await res.json();
          if (data && typeof data.short_url === "string") {
            resolvedShareUrl = data.short_url;
            localStorage.setItem(cacheKey, resolvedShareUrl);
            return;
          }
        }
      } catch (_) {}

      // 2. フォールバック1: CORS対応の da.gd で短縮を試行
      try {
        const res2 = await fetch("https://da.gd/s?url=" + encodeURIComponent(longUrl));
        if (res2.ok) {
          const txt = (await res2.text()).trim();
          if (txt.startsWith("https://da.gd/")) {
            resolvedShareUrl = txt;
            localStorage.setItem(cacheKey, resolvedShareUrl);
            return;
          }
        }
      } catch (_) {}
    }

    // 3. フォールバック2: JSONP対応の is.gd で短縮を試行
    try {
      const shortUrl = await shortenUrlViaIsGdJsonp(longUrl);
      if (shortUrl) {
        resolvedShareUrl = shortUrl;
        localStorage.setItem(cacheKey, resolvedShareUrl);
      }
    } catch (_) {}
  }

  prepareShortShareUrl();

  btnShare.addEventListener("click", async () => {
    const title = btnShare.dataset.title || "クリーニング屋の常連";
    const sc = Number(btnShare.dataset.score || 0).toLocaleString();
    const tm = btnShare.dataset.time || "0.0";
    const fee = Number(btnShare.dataset.cleaning || 0).toLocaleString();
    const cause = fatalStain ? fatalStain.spec.name : "謎の汁";

    const lines = [
      `【悲報】おろしたての白T、${tm}秒で「${cause}」により死亡👕💥`,
      `🏆 スコア：${sc}点`,
      `🦵 股下スルー：${crotchGrazeCount}回 / 🙇 ヒヤリ：${headGrazeCount}回`,
      `🎖 称号：『${title}』`,
      `💸 推定しみ抜き代：¥${fee}`,
      `#おろしたての白Tシャツ死守ゲーム #白T死守`,
    ];

    const baseText = lines.join("\n");
    const shareText = resolvedShareUrl ? `${baseText}\n${resolvedShareUrl}` : baseText;

    const openTweetIntent = () => {
      let tweetUrl =
        "https://twitter.com/intent/tweet?text=" + encodeURIComponent(baseText);
      if (resolvedShareUrl) {
        tweetUrl += "&url=" + encodeURIComponent(resolvedShareUrl);
      }
      window.open(tweetUrl, "_blank", "noopener,noreferrer");
    };

    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ text: shareText });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") {
          return;
        }
        openTweetIntent();
        return;
      }
    }

    openTweetIntent();
  });

  // ------------------------------------------------------------
  // ゲームループ起動
  // ------------------------------------------------------------
  function loop(now) {
    const dt = (now - lastTimestamp) / 1000;
    lastTimestamp = now;

    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
})();
