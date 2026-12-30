(function () {
  'use strict';

  const NP = (window.NP = window.NP || {});
  const TAU = Math.PI * 2;

  function fillBase(ctx, r, color) {
    ctx.fillStyle = color;
    ctx.fillRect(-r * 1.1, -r * 1.1, r * 2.2, r * 2.2);
  }

  function gradientFill(ctx, r, stops, x0, y0, x1, y1) {
    const g = ctx.createLinearGradient(x0 * r, y0 * r, x1 * r, y1 * r);
    stops.forEach((s) => g.addColorStop(s[0], s[1]));
    ctx.fillStyle = g;
    ctx.fillRect(-r * 1.1, -r * 1.1, r * 2.2, r * 2.2);
  }

  const patterns = {
    solid(ctx, skin, r) {
      gradientFill(ctx, r, [
        [0, NP.lighten(skin.base, 0.12)],
        [0.48, skin.base],
        [1, NP.darken(skin.base, 0.42)],
      ], -0.8, -0.9, 0.8, 0.9);
      const g = ctx.createRadialGradient(-r * 0.28, -r * 0.34, r * 0.05, 0, 0, r * 1.05);
      g.addColorStop(0, 'rgba(255,255,255,.22)');
      g.addColorStop(0.6, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(-r, -r, r * 2, r * 2);
    },

    stripes(ctx, skin, r) {
      fillBase(ctx, r, NP.darken(skin.base, 0.34));
      ctx.save();
      ctx.rotate(-0.62);
      const w = r * 0.34;
      for (let x = -r * 2.4; x < r * 2.4; x += w * 2) {
        const g = ctx.createLinearGradient(x, 0, x + w, 0);
        g.addColorStop(0, skin.base);
        g.addColorStop(1, skin.accent);
        ctx.fillStyle = g;
        ctx.fillRect(x, -r * 2, w, r * 4);
      }
      ctx.restore();
    },

    'flag-br'(ctx, skin, r) {
      fillBase(ctx, r, skin.base);
      const g = ctx.createLinearGradient(0, -r, 0, r);
      g.addColorStop(0, NP.lighten(skin.base, 0.12));
      g.addColorStop(1, NP.darken(skin.base, 0.25));
      ctx.fillStyle = g;
      ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.74);
      ctx.lineTo(r * 0.76, 0);
      ctx.lineTo(0, r * 0.74);
      ctx.lineTo(-r * 0.76, 0);
      ctx.closePath();
      ctx.fillStyle = skin.accent;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.35, 0, TAU);
      ctx.fillStyle = '#173b9c';
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.35, 0, TAU);
      ctx.clip();
      ctx.strokeStyle = 'rgba(255,255,255,.95)';
      ctx.lineWidth = r * 0.13;
      ctx.beginPath();
      ctx.arc(0, r * 0.5, r * 0.5, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.restore();
    },

    'flag-jp'(ctx, skin, r) {
      const g = ctx.createLinearGradient(0, -r, 0, r);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(1, '#d8deee');
      fillBase(ctx, r, g);
      const rg = ctx.createRadialGradient(-r * 0.12, -r * 0.14, r * 0.04, 0, 0, r * 0.5);
      rg.addColorStop(0, NP.lighten(skin.accent, 0.25));
      rg.addColorStop(0.65, skin.accent);
      rg.addColorStop(1, NP.darken(skin.accent, 0.25));
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.47, 0, TAU);
      ctx.fillStyle = rg;
      ctx.fill();
    },

    'flag-fr'(ctx, skin, r) {
      ctx.fillStyle = skin.base;
      ctx.fillRect(-r, -r, r * 0.76, r * 2);
      ctx.fillStyle = '#f6f7ff';
      ctx.fillRect(-r * 0.24, -r, r * 0.48, r * 2);
      ctx.fillStyle = skin.accent;
      ctx.fillRect(r * 0.24, -r, r * 0.9, r * 2);
      // subtle vertical shading
      gradientFill(ctx, r, [
        [0, 'rgba(255,255,255,.25)'],
        [0.45, 'rgba(255,255,255,0)'],
        [1, 'rgba(0,0,0,.35)'],
      ], -0.7, -0.8, 0.7, 0.8);
    },

    chevron(ctx, skin, r) {
      fillBase(ctx, r, NP.darken(skin.base, 0.52));
      const step = r * 0.48;
      for (let y = -r * 1.5; y < r * 1.3; y += step) {
        ctx.beginPath();
        ctx.moveTo(-r * 1.15, y);
        ctx.lineTo(0, y + r * 0.42);
        ctx.lineTo(r * 1.15, y);
        ctx.lineTo(r * 1.15, y + r * 0.2);
        ctx.lineTo(0, y + r * 0.62);
        ctx.lineTo(-r * 1.15, y + r * 0.2);
        ctx.closePath();
        ctx.fillStyle = skin.accent;
        ctx.fill();
        ctx.fillStyle = skin.base;
        ctx.globalAlpha = 0.25;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    },

    grid(ctx, skin, r) {
      fillBase(ctx, r, NP.darken(skin.base, 0.45));
      ctx.strokeStyle = skin.accent;
      ctx.lineWidth = Math.max(1.2, r * 0.105);
      ctx.shadowColor = skin.glow;
      ctx.shadowBlur = r * 0.18;
      const gap = r * 0.5;
      for (let v = -r * 1.5; v <= r * 1.5; v += gap) {
        ctx.beginPath();
        ctx.moveTo(v, -r * 1.5);
        ctx.lineTo(v, r * 1.5);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-r * 1.5, v);
        ctx.lineTo(r * 1.5, v);
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
    },

    dots(ctx, skin, r) {
      gradientFill(ctx, r, [
        [0, NP.lighten(skin.base, 0.1)],
        [1, NP.darken(skin.base, 0.3)],
      ], -0.7, -0.8, 0.7, 0.8);
      ctx.fillStyle = skin.accent;
      const gap = r * 0.52;
      let row = 0;
      for (let y = -r * 1.4; y <= r * 1.4; y += gap * 0.86) {
        const offset = row % 2 ? gap * 0.5 : 0;
        for (let x = -r * 1.4 + offset; x <= r * 1.4; x += gap) {
          ctx.beginPath();
          ctx.arc(x, y, r * 0.135, 0, TAU);
          ctx.fill();
        }
        row++;
      }
    },

    metal(ctx, skin, r) {
      gradientFill(ctx, r, [
        [0, NP.darken(skin.base, 0.42)],
        [0.24, skin.base],
        [0.42, skin.accent],
        [0.58, skin.base],
        [0.8, NP.darken(skin.base, 0.3)],
        [1, NP.darken(skin.base, 0.5)],
      ], -1, -1, 1, 1);
      ctx.save();
      ctx.rotate(-0.55);
      ctx.fillStyle = 'rgba(255,255,255,.36)';
      ctx.beginPath();
      ctx.ellipse(-r * 0.1, -r * 0.34, r * 0.6, r * 0.15, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.18)';
      ctx.beginPath();
      ctx.ellipse(r * 0.15, r * 0.52, r * 0.5, r * 0.09, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = NP.rgba(skin.accent, 0.55);
      ctx.lineWidth = r * 0.07;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.7, -2.5, -0.9);
      ctx.stroke();
    },

    crystal(ctx, skin, r) {
      fillBase(ctx, r, NP.darken(skin.base, 0.5));
      const top = [0, -r * 1.05];
      const right = [r * 0.92, -r * 0.05];
      const bottom = [0, r * 1.05];
      const left = [-r * 0.92, -r * 0.05];
      const midL = [-r * 0.36, -r * 0.08];
      const midR = [r * 0.36, -r * 0.08];

      function facet(points, color) {
        ctx.beginPath();
        ctx.moveTo(points[0][0], points[0][1]);
        for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
        ctx.closePath();
        ctx.fillStyle = color;
        ctx.fill();
      }

      facet([top, midL, left], NP.lighten(skin.base, 0.42));
      facet([top, midR, midL], skin.accent);
      facet([top, right, midR], NP.lighten(skin.base, 0.18));
      facet([left, midL, bottom], skin.base);
      facet([midL, midR, bottom], NP.darken(skin.base, 0.14));
      facet([midR, right, bottom], NP.darken(skin.base, 0.38));

      ctx.strokeStyle = 'rgba(255,255,255,.55)';
      ctx.lineWidth = Math.max(1, r * 0.045);
      ctx.beginPath();
      ctx.moveTo(top[0], top[1]);
      ctx.lineTo(left[0], left[1]);
      ctx.lineTo(bottom[0], bottom[1]);
      ctx.lineTo(right[0], right[1]);
      ctx.closePath();
      ctx.moveTo(midL[0], midL[1]);
      ctx.lineTo(midR[0], midR[1]);
      ctx.moveTo(midL[0], midL[1]);
      ctx.lineTo(bottom[0], bottom[1]);
      ctx.moveTo(midR[0], midR[1]);
      ctx.lineTo(bottom[0], bottom[1]);
      ctx.stroke();
    },

    cosmic(ctx, skin, r) {
      gradientFill(ctx, r, [
        [0, '#1a0b3d'],
        [0.55, NP.darken(skin.base, 0.55)],
        [1, '#090416'],
      ], -0.9, -0.9, 0.9, 0.9);
      const rng = NP.mulberry32(7331);
      for (let i = 0; i < 16; i++) {
        const a = rng() * TAU;
        const d = Math.sqrt(rng()) * r * 0.86;
        const size = r * (0.025 + rng() * 0.045);
        ctx.beginPath();
        ctx.arc(Math.cos(a) * d, Math.sin(a) * d, size, 0, TAU);
        ctx.fillStyle = i % 3 === 0 ? skin.accent : 'rgba(255,255,255,.8)';
        ctx.fill();
      }
      ctx.save();
      ctx.rotate(0.45);
      ctx.strokeStyle = NP.rgba(skin.accent, 0.8);
      ctx.lineWidth = r * 0.17;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.68, r * 0.3, 0, 0.15, 2.55);
      ctx.stroke();
      ctx.strokeStyle = NP.rgba(skin.base, 0.75);
      ctx.lineWidth = r * 0.1;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.48, r * 0.2, 0, 3.4, 5.6);
      ctx.stroke();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.17, 0, TAU);
      ctx.fillStyle = skin.accent;
      ctx.shadowColor = skin.accent;
      ctx.shadowBlur = r * 0.35;
      ctx.fill();
      ctx.shadowBlur = 0;
    },

    crown(ctx, skin, r) {
      gradientFill(ctx, r, [
        [0, NP.lighten(skin.base, 0.16)],
        [0.55, skin.base],
        [1, NP.darken(skin.base, 0.42)],
      ], -0.8, -0.9, 0.8, 0.9);
      // crown body
      ctx.beginPath();
      ctx.moveTo(-r * 0.58, r * 0.16);
      ctx.lineTo(-r * 0.68, -r * 0.42);
      ctx.lineTo(-r * 0.3, -r * 0.16);
      ctx.lineTo(0, -r * 0.58);
      ctx.lineTo(r * 0.3, -r * 0.16);
      ctx.lineTo(r * 0.68, -r * 0.42);
      ctx.lineTo(r * 0.58, r * 0.16);
      ctx.closePath();
      const g = ctx.createLinearGradient(-r * 0.6, -r * 0.5, r * 0.6, r * 0.2);
      g.addColorStop(0, NP.lighten(skin.accent, 0.3));
      g.addColorStop(0.5, skin.accent);
      g.addColorStop(1, NP.darken(skin.accent, 0.25));
      ctx.fillStyle = g;
      ctx.fill();
      ctx.fillStyle = NP.darken(skin.accent, 0.22);
      ctx.fillRect(-r * 0.58, r * 0.16, r * 1.16, r * 0.16);
      const gems = [-0.4, 0, 0.4];
      gems.forEach((gx, i) => {
        ctx.beginPath();
        ctx.arc(gx * r, -r * 0.13 - (i === 1 ? r * 0.13 : 0), r * 0.075, 0, TAU);
        ctx.fillStyle = i === 1 ? '#ffffff' : '#ff4d6d';
        ctx.fill();
      });
      // sparkle
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      ctx.beginPath();
      ctx.arc(-r * 0.34, -r * 0.44, r * 0.045, 0, TAU);
      ctx.fill();
    },
  };

  /**
   * Draws a circular player token with its skin.
   * The context is translated/rotated internally, so x/y are world or CSS pixels.
   */
  NP.drawSkin = function (ctx, skin, x, y, r, angle, time, opts) {
    const options = opts || {};
    const pat = patterns[skin.pattern] || patterns.solid;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle || 0);

    if (options.glow) {
      ctx.save();
      ctx.shadowColor = skin.glow || skin.base;
      ctx.shadowBlur = r * (options.glow === true ? 0.95 : options.glow);
      ctx.fillStyle = skin.base;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.96, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, TAU);
    ctx.clip();
    pat(ctx, skin, r, time || 0, options);
    // Gloss + depth shading over the pattern.
    const g = ctx.createRadialGradient(-r * 0.36, -r * 0.45, r * 0.04, -r * 0.12, -r * 0.15, r * 1.22);
    g.addColorStop(0, 'rgba(255,255,255,.34)');
    g.addColorStop(0.38, 'rgba(255,255,255,.05)');
    g.addColorStop(0.72, 'rgba(0,0,0,.05)');
    g.addColorStop(1, 'rgba(0,0,0,.38)');
    ctx.fillStyle = g;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();

    // Rim (thick cartoon outline like Paper.io characters)
    ctx.lineWidth = Math.max(1.6, r * 0.17);
    ctx.strokeStyle = 'rgba(4,7,18,.78)';
    ctx.beginPath();
    ctx.arc(0, 0, r - ctx.lineWidth * 0.4, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = Math.max(0.9, r * 0.06);
    ctx.strokeStyle = 'rgba(255,255,255,.5)';
    ctx.beginPath();
    ctx.arc(0, 0, r - r * 0.2, -2.55, -0.5);
    ctx.stroke();

    if (options.eyes) {
      // Two cute eyes that look where the character is heading.
      const blink = Math.sin((time || 0) * 1.9 + 0.7) > 0.988 ? 0.16 : 1;
      for (let side = -1; side <= 1; side += 2) {
        ctx.beginPath();
        ctx.ellipse(r * 0.28, side * r * 0.42, r * 0.24, r * 0.28 * blink, 0, 0, TAU);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.strokeStyle = 'rgba(6,10,24,0.6)';
        ctx.lineWidth = Math.max(0.8, r * 0.055);
        ctx.stroke();
        if (blink > 0.5) {
          ctx.beginPath();
          ctx.arc(r * 0.4, side * r * 0.42, r * 0.12, 0, TAU);
          ctx.fillStyle = '#071022';
          ctx.fill();
        }
      }
    }

    if (options.facing) {
      // Small arrow-head so the player can see the movement direction.
      ctx.save();
      ctx.translate(r * 0.58, 0);
      ctx.beginPath();
      ctx.moveTo(r * 0.34, 0);
      ctx.lineTo(-r * 0.16, -r * 0.26);
      ctx.lineTo(-r * 0.06, 0);
      ctx.lineTo(-r * 0.16, r * 0.26);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,.95)';
      ctx.strokeStyle = 'rgba(4,7,18,.65)';
      ctx.lineWidth = Math.max(0.8, r * 0.07);
      ctx.stroke();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  };

  NP.drawSkinPreview = function (canvas, skin, opts) {
    const options = opts || {};
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = options.size || Math.max(36, Math.round(canvas.clientWidth || 64));
    const pixel = Math.round(size * dpr);
    if (canvas.width !== pixel || canvas.height !== pixel) {
      canvas.width = pixel;
      canvas.height = pixel;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const r = size * (options.radius || 0.33);
    NP.drawSkin(ctx, skin, size / 2, size / 2, r, 0, 0, { glow: 0.65, eyes: true });
  };
})();
