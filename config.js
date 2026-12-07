/**
 * config.js
 * ゲーム全体のバランス調整・当たり判定・難易度スケーリングを集約した設定ファイル
 */
window.GAME_CONFIG = {
  // 論理キャンバスサイズ（16:9に近い横長ステージ）
  STAGE: {
    WIDTH: 900,
    HEIGHT: 520,
    GROUND_Y: 448, // 地面のY座標
  },

  // プレイヤーの物理＆当たり判定パラメータ
  PLAYER: {
    MOVE_SPEED: 390,          // 左右移動速度 (px/sec) ※ボタン・ドラッグ共通
    DRAG_SENSITIVITY: 1.0,    // スマホ画面ドラッグ時の指移動距離に対する目標移動倍率（最高速度はMOVE_SPEEDに制限）
    JUMP_VELOCITY: -555,      // 開脚ジャンプ初速 (px/sec) ※頂点まで約78px上昇
    GRAVITY: 1900,            // 重力加速度 (px/sec^2)
    FAST_FALL_MULTIPLIER: 1.75,// 空中で「↓」を押した時の急降下倍率

    // 通常立ち状態の寸法（足元 y = player.y 基準の相対座標）
    HEAD_VISUAL_RADIUS: 17,   // 頭の見た目の半径（描画用）
    HEAD_RADIUS: 10,          // 頭の当たり判定半径（見た目17pxより小さめにし、かすり被弾を防止）
    TORSO_WIDTH: 38,          // 白Tシャツ（胴体）の横幅（当たり判定）
    TORSO_HEIGHT_STAND: 54,   // 立ち時の胴体の高さ
    TORSO_HEIGHT_CROUCH: 28,  // しゃがみ時の胴体の高さ
    LEG_HEIGHT_STAND: 44,     // 立ち時の足の長さ
    LEG_HEIGHT_CROUCH: 14,    // しゃがみ時の足の長さ
    LEG_VISUAL_THICKNESS: 8,  // 足の見た目の太さ（描画用）
    LEG_THICKNESS: 2.5,       // 足のカプセル当たり判定の太さ（半径：見た目より大幅に小さく設定）
    LEG_HITBOX_LENGTH_RATIO: 0.65, // 股関節から足先までのうち当たり判定を持たせる割合（つま先・靴先は判定なし）

    // 180度に近い大開脚ジャンプ時のポーズ・股下スルー判定
    // 横から飛んでくる汁も股下を通過できるよう、足先を左右へ大きく持ち上げる大開脚フォーム
    SPLIT_LEG_SPREAD_X: 58,   // 開脚時の足先の左右への広がり幅 (px)
    SPLIT_LEG_DROP_Y: 10,     // 開脚時の股関節から足先までの下方向オフセット (px)

    // 【重要】股下スルー（特大グレイズ）判定ボックス（開脚した両足・股関節直下の空間）
    CROTCH_GRAZE_BOX: {
      WIDTH: 86,              // 開脚した両足のあいだの横幅
      HEIGHT: 62,             // 股下の縦幅（ここを汁が通過すると「神回避!!」）
      OFFSET_Y: 6,            // 股関節（胴体下端）からの下方向オフセット
    },

    // 【重要】頭上ギリギリしゃがみ（ヒヤリハット）判定ボックス（しゃがみ時の頭上空間）
    HEAD_GRAZE_BOX: {
      WIDTH: 60,              // 頭上の判定横幅
      HEIGHT: 51,             // 頭スレスレ上方の高さ幅（頭判定10pxに合わせて調整）
      OFFSET_Y: 0,            // 頭当たり判定上端からのオフセット
    },
  },

  // スコア＆コンボ・倍率システム
  SCORING: {
    SURVIVAL_POINTS_PER_SEC: 25, // 生存しているだけで入る基本点/秒
    CROTCH_GRAZE_BASE: 500,      // 股下スルー基本ボーナス
    CROTCH_MULT_ADD: 0.5,        // 股下スルー時の倍率加算 (+0.5x)
    HEAD_GRAZE_BASE: 250,        // 頭上ヒヤリハット基本ボーナス
    HEAD_MULT_ADD: 0.3,          // 頭上ヒヤリハット時の倍率加算 (+0.3x)
    MAX_MULTIPLIER: 10.0,        // 最大スコア倍率
    COMBO_HOLD_SEC: 4.2,         // グレイズ後、倍率が維持される秒数
    COMBO_DECAY_PER_SEC: 0.65,   // 時間切れ後に倍率が下がる速度 (/sec)

    // スローモーション＆画面揺れ演出
    SLOWMO_SCALE: 0.22,          // 股下スルー時のゲーム速度倍率
    SLOWMO_DURATION: 0.24,       // 股下スルー時のスロー持続秒数（実時間）
  },

  // 難易度スケーリング（時間経過による加速・高頻度化）
  DIFFICULTY: {
    INITIAL_SPAWN_INTERVAL: 1.35,// 開始直後の出現間隔（秒）
    MIN_SPAWN_INTERVAL: 0.36,    // 限界時の最小出現間隔（秒）
    RAMP_UP_SECONDS: 75,         // 最高難易度付近に達するまでの秒数
    MAX_SPEED_MULTIPLIER: 1.65,  // 時間経過による弾速の最大倍率
    DOUBLE_SPAWN_START_SEC: 18,  // 2連同時発射が解禁される秒数
    DOUBLE_SPAWN_MAX_CHANCE: 0.38,// 後半の同時発射確率
  },

  // 障害物（汁・汚れ）4種類の個別パラメータ
  OBSTACLES: {
    // 1. カレーのルー（放物線）
    CURRY: {
      id: "curry",
      name: "濃厚ビーフカレーのルー",
      color: "#8b4513",
      subColor: "#b5651d",
      radius: 13,
      weight: 30,
      cleaningCost: 2400,
      gravity: 680,
      speedXMin: 270,
      speedXMax: 430,
    },
    // 2. ミートソースの麺（低空・高速水平 → 開脚ジャンプ＆股下スルーの好機！）
    MEAT_SAUCE: {
      id: "meat",
      name: "ボロネーゼ・ミートソース麺",
      color: "#c1121f",
      subColor: "#f4a261",
      radius: 10,
      weight: 32,
      cleaningCost: 1980,
      speedXMin: 430,
      speedXMax: 580,
      // 地面からの高さ範囲（立ち状態の下半身〜裾に当たり、大開脚ジャンプで股下を通しやすい絶妙な高さ）
      heightFromGroundMin: 38,
      heightFromGroundMax: 62,
    },
    // 3. ラー油・醤油の飛沫（顔〜胸の高さに一直線 → しゃがみ回避＆頭上ヒヤリの好機！）
    CHILI_SOY: {
      id: "chili",
      name: "激辛ラー油＆特選醤油",
      color: "#d62828",
      subColor: "#3d1c02",
      radius: 9,
      weight: 28,
      cleaningCost: 2800,
      speedXMin: 450,
      speedXMax: 610,
      // 立ち状態の胸〜アゴの高さ（しゃがむとちょうど頭上10〜30pxを通過！）
      heightFromGroundMin: 88,
      heightFromGroundMax: 108,
    },
    // 4. 揚げ物の油ハネ（予告「!」マークのあとにランダム高度で超高速飛来）
    HOT_OIL: {
      id: "oil",
      name: "揚げたてトンカツの油ハネ",
      color: "#e09f3e",
      subColor: "#fff3b0",
      radius: 7,
      weight: 22,
      cleaningCost: 1500,
      warningDuration: 0.58, // 「!」予告表示秒数
      speedXMin: 680,
      speedXMax: 840,
      heightFromGroundMin: 26,
      heightFromGroundMax: 115,
    },
  },

  // X（Twitter）シェア用URL設定
  SHARE: {
    // 任意の固定短縮URL（x.gd等で発行したもの）を使いたい場合はここに設定（空文字なら自動でURL短縮APIを使用）
    CUSTOM_SHORT_URL: "https://x.gd/PksHT",
    // ローカル環境（file:// や localhost）でテストした際に短縮対象とする公開URL
    FALLBACK_PUBLIC_URL: "https://masakikki.github.io/White-Tshirt-survival/",
  },
};
