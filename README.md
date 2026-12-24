# 中国高校手绘漫步 · Ghibli Campus

一个基于 **Three.js + 2.5D 深度视差** 构建的开源手绘交互式中国高校校园画卷项目。收录 **38 所高校、636 处地标**，按教育部院校代码（国标代码 `10001`–`10730`）排序，每所高校均配有多角度实景考据重绘插画、手绘俯视地图、深度遮挡层以及专属纯器乐配乐。

## 在线体验（GitHub Pages）

- **主页入口**：https://accum-dai.github.io/ghibli-campus/
- 按地区筛选（华北 / 华东 / 华中 / 华南 / 东北 / 西南 / 西北）或按校名、英文名、城市、院校代码实时搜索
- 主页封面涵盖 10 种不同的天空、云层、光影与季节氛围（积云、晚霞、秋空鱼鳞云、卷云、晨曦、海风/高原条云、春日薄雾、蓝调暮色、阴天柔光、冬晴初雪）

## 交互方式

- **桌面端**：`WASD` 或 **方向键** 漫步；靠近传送点进入相邻地标；`M` 打开手绘校园地图点击直达；`I` 查看地标介绍；`♪` 开关背景器乐。
- **移动端**：左下角虚拟摇杆移动，右上角按钮切换音乐、地图与介绍。

## 项目结构

```text
.
├── index.html          # 高校总览门户主页
├── universities.json   # 38 所高校元数据（代码、校区、城市、封面、地标数、配乐风格）
├── shared/
│   ├── vendor/         # Three.js 运行库（全站共享）
│   └── sprites/        # 人物与小猫手绘精灵图（全站共享）
└── <slug>/             # 各高校独立目录（如 pku/、tsinghua/、tongji/、lzu/ 等）
    ├── index.html
    ├── game.js
    ├── game.css
    ├── cover.jpg       # 主页独立封面
    ├── art/            # 场景手绘插画
    ├── audio/          # 校园专属纯器乐 MP3
    └── scenes/
        ├── scenes.json
        ├── map_painted.jpg
        ├── map_base.png
        ├── depth/      # 8 位灰度深度图
        └── meta/       # 行走多边形、视平线与出生点元数据
```

## 本地运行

由于页面通过 `fetch()` 加载 `scenes.json` 与 ES Module，请使用任意静态 HTTP 服务打开（不要直接双击 `file://`）：

```bash
python3 -m http.server 8760
```

然后访问 `http://127.0.0.1:8760/`。

## 开源协议与素材说明

- **代码许可**：本项目源码采用 [MIT License](LICENSE) 开源（Copyright © 2026 Dongyang Dai / `accum-dai`）。
- **视觉与音频素材说明**：校园手绘插画、手绘地图、深度图与各校专属纯器乐均为 AI 辅助生成并经人工校验整理的作品，仅用于文化展示、学习与非商业交流。第三方依赖 `shared/vendor/three.module.js` 遵循 [Three.js MIT License](https://github.com/mrdoob/three.js/blob/dev/LICENSE)。
- 各高校建筑名称与校门题字归对应高校所有。

---

## English Summary

**Ghibli Campus** is an open-source 2.5D hand-painted interactive campus walk featuring **38 Chinese universities and 636 landmarks**, ordered strictly by 5-digit MOE institution code (`10001`–`10730`). Built with vanilla HTML/CSS/JS and Three.js, it combines parallax depth maps, walkable polygons, painted overview maps, and custom instrumental music per campus.

- Live demo: https://accum-dai.github.io/ghibli-campus/
- Local preview: `python3 -m http.server 8760`
- License: [MIT](LICENSE) for source code (illustrations and instrumental music are AI-generated assets for non-commercial educational and cultural showcase).
