// WebGL2 ES 3.00 Unified Parameterized Live2D-Style Mesh Deformation Shaders
// Single unified pipeline serving precision_9pose (rigType=1), custom_calibrated (rigType=2), and generic (rigType=0).
(function (root) {
  'use strict';

  const VERT_SRC = `#version 300 es
    precision highp float;
    precision highp int;

    in vec2 a_uv;
    out vec2 v_uv;

    uniform vec2 u_resolution;
    uniform vec2 u_anchor;      // world CSS position of feet (mode=0/2/5) or pinch (mode=1/4)
    uniform float u_scale;      // displaySize / 512.0
    uniform int u_mode;         // 0 = standing, 1 = low-lift, 2 = sitting, 4 = high-lift, 5 = falling
    uniform int u_rigType;      // 1 = precision_9pose, 2 = custom_calibrated, 0 = generic
    uniform int u_layerMode;    // 0 = single-layer, 1 = high-lift body+legs, 2 = high-lift armL, 3 = high-lift armR
    uniform float u_time;

    // Live2D continuous parameters
    uniform float u_breath;
    uniform float u_bodyScaleX;
    uniform float u_bodyScaleY;
    uniform float u_bodyLean;
    uniform float u_headTilt;
    uniform float u_headBounceY;
    uniform float u_lookX;
    uniform float u_lookY;
    uniform vec2 u_hairVec;
    uniform vec2 u_coatVec;
    uniform float u_airTilt;

    // Sitting alternating leg-swing parameters
    uniform float u_legPhase;
    uniform float u_legAmp;
    uniform float u_sitSeatY;

    // Soft-body mochi cheek-pinch parameters (in 512x512 sprite space)
    uniform vec2 u_cheekOrigin;
    uniform vec2 u_cheekPull;

    // Dangling pendulum, 2D elastic cloth pull & squash-pop transition parameters
    uniform float u_dangleAngle;
    uniform float u_whipBend;
    uniform vec2 u_dangleScale;
    uniform vec2 u_clothPull;
    uniform vec2 u_pinchAnchor;

    float gauss2d(vec2 p, vec2 c, vec2 r) {
      vec2 d = (p - c) / r;
      return exp(-dot(d, d));
    }

    vec2 rotate2d(vec2 p, vec2 pivot, float ang) {
      float c = cos(ang);
      float s = sin(ang);
      vec2 q = p - pivot;
      return pivot + vec2(q.x * c - q.y * s, q.x * s + q.y * c);
    }

    // Smooth rectangular box mask: smoothstep ramps on [x0..x1], [x3..x2], [y0..y1] (and optional [y3..y2])
    float bandX(float x, float l0, float l1, float r0, float r1) {
      return smoothstep(l0, l1, x) * smoothstep(r0, r1, x);
    }

    void main() {
      v_uv = a_uv;
      vec2 orig = a_uv * 512.0;
      vec2 p = orig;
      bool isMask = (u_rigType == 1);
      vec2 worldPos;

      if (u_mode == 4) {
        // === HIGH-ALTITUDE BACK-LIFTED LIMP DROOP (glued 100% under cursor at pinch anchor) ===
        // Supports independent multi-layer passes (u_layerMode: 1=body+legs, 2=armL, 3=armR) and 0=single-layer fallback.
        vec2 pinch = isMask ? vec2(348.0, 171.0) : u_pinchAnchor;
        float t = clamp((orig.y - pinch.y) / max(120.0, (isMask ? 466.0 : 470.0) - pinch.y), 0.0, 1.0);
        float sharedArm = sin(u_time * 3.5) * 0.09 + u_whipBend * 0.0062;

        if (u_layerMode == 2) {
          // Layered Left Arm pass: pinned smoothly at shoulder under collar, swinging cleanly over hair
          float wSwingL = smoothstep(isMask ? 306.0 : 268.0, isMask ? 332.0 : 304.0, orig.y);
          if (wSwingL > 0.001) {
            p = mix(p, rotate2d(p, isMask ? vec2(224.0, 310.0) : vec2(215.0, 290.0), sharedArm + sin(u_time * 4.5 + 0.35) * 0.075), wSwingL);
          }
        } else if (u_layerMode == 3) {
          // Layered Right Arm + Tassel pass: independent shoulder swing in front of body & left leg (zero leg distortion!)
          float wSwingR = smoothstep(isMask ? 298.0 : 268.0, isMask ? 326.0 : 304.0, orig.y);
          if (wSwingR > 0.001) {
            p = mix(p, rotate2d(p, isMask ? vec2(290.0, 302.0) : vec2(280.0, 290.0), sharedArm + sin(u_time * 4.9 - 0.85) * 0.075), wSwingR);
          }
        } else {
          if (u_layerMode == 0) {
            // Single-layer fallback (for characters without split arm layers): cap y cleanly below hands
            float armCapY = smoothstep(isMask ? 404.0 : 394.0, isMask ? 372.0 : 362.0, orig.y);
            float wArmL = smoothstep(isMask ? 292.0 : 268.0, isMask ? 326.0 : 304.0, orig.y) * armCapY
                        * bandX(orig.x, isMask ? 188.0 : 145.0, isMask ? 206.0 : 175.0, isMask ? 258.0 : 256.0, isMask ? 242.0 : 232.0);
            float wArmR = smoothstep(isMask ? 290.0 : 268.0, isMask ? 324.0 : 304.0, orig.y) * armCapY
                        * bandX(orig.x, isMask ? 252.0 : 246.0, isMask ? 268.0 : 268.0, isMask ? 308.0 : 320.0, isMask ? 292.0 : 296.0);
            if (wArmL > 0.001) {
              p = mix(p, rotate2d(p, isMask ? vec2(228.0, 302.0) : vec2(215.0, 290.0), sharedArm + sin(u_time * 4.5 + 0.35) * 0.075), wArmL);
            }
            if (wArmR > 0.001) {
              p = mix(p, rotate2d(p, isMask ? vec2(284.0, 302.0) : vec2(280.0, 290.0), sharedArm + sin(u_time * 4.9 - 0.85) * 0.075), wArmR);
            }
          }

          // Coupled-pendulum Left & Right dangling legs with smooth, grid-safe ramps inside transparent gaps
          float legTop0 = isMask ? 340.0 : 342.0;
          float legTop1 = isMask ? 376.0 : 378.0;
          float wLegL = smoothstep(legTop0, legTop1, orig.y)
                      * bandX(orig.x, isMask ? 293.0 : 266.0, isMask ? 307.0 : 294.0, isMask ? 362.0 : 354.0, isMask ? 349.0 : 336.0);
          float wLegR = smoothstep(legTop0, legTop1, orig.y)
                      * bandX(orig.x, isMask ? 350.0 : 340.0, isMask ? 363.0 : 358.0, isMask ? 426.0 : 438.0, isMask ? 410.0 : 412.0);
          float sharedLeg = sin(u_time * 3.6) * (isMask ? 0.088 : 0.085) + u_whipBend * (isMask ? 0.0052 : 0.0048);
          if (wLegL > 0.001) {
            p = mix(p, rotate2d(p, vec2(isMask ? 330.0 : 322.0, 348.0), sharedLeg + sin(u_time * 4.4 + 0.25) * 0.042), wLegL);
          }
          if (wLegR > 0.001) {
            p = mix(p, rotate2d(p, vec2(isMask ? 384.0 : 378.0, 348.0), sharedLeg + sin(u_time * 4.4 - 0.55) * 0.042), wLegR);
          }

          // Draping hair curtain + trailing back coat/scarf sway (body pass only; cap wBack strictly to coat-tail above y=394 so right leg stays rigid!)
          float wHair = smoothstep(isMask ? 235.0 : 230.0, isMask ? 165.0 : 155.0, orig.x)
                      * smoothstep(isMask ? 200.0 : 190.0, isMask ? 405.0 : 370.0, orig.y);
          p.x += wHair * sin(u_time * 3.3 - orig.y * 0.016) * (isMask ? 6.0 : 5.8);
          float wBack = smoothstep(isMask ? 406.0 : 350.0, isMask ? 426.0 : 410.0, orig.x)
                      * smoothstep(isMask ? 255.0 : 240.0, isMask ? 345.0 : 365.0, orig.y)
                      * (isMask ? smoothstep(398.0, 372.0, orig.y) : 1.0);
          p.x += wBack * (sin(u_time * (isMask ? 4.6 : 4.5) - orig.y * (isMask ? 0.025 : 0.024)) * (isMask ? 4.5 : 4.6) + u_whipBend * 0.22);
        }

        // Shared body whip, head sag, elastic cloth pull, squash & global pendulum (keeps shoulders 100% locked!)
        p.x += u_whipBend * (t * t);

        float wHeadSag = gauss2d(orig, isMask ? vec2(215.0, 210.0) : vec2(210.0, 200.0), isMask ? vec2(95.0, 85.0) : vec2(96.0, 86.0));
        p.y += wHeadSag * (2.2 + sin(u_time * 3.1) * (isMask ? 2.0 : 2.1));

        float vertCone = smoothstep(pinch.y + (isMask ? 114.0 : 108.0), pinch.y, orig.y);
        float horizCone = bandX(orig.x, pinch.x - (isMask ? 54.0 : 58.0), pinch.x - (isMask ? 2.0 : 0.0), pinch.x + 84.0, pinch.x + (isMask ? 6.0 : 8.0));
        float wTip = clamp(max(pow(clamp(vertCone * horizCone, 0.0, 1.0), 0.72), gauss2d(orig, pinch, isMask ? vec2(22.0, 26.0) : vec2(24.0, 28.0))), 0.0, 1.0);

        vec2 pull = vec2(u_clothPull.x, -u_clothPull.y);
        p -= (1.0 - wTip) * pull;

        // Poisson fabric tautness across stretched cloth cone neck
        float pullMag = clamp(u_clothPull.y / 32.0 + abs(u_clothPull.x) / 38.0, -0.25, 1.35);
        float wNeck = gauss2d(orig, vec2(pinch.x + 4.0, pinch.y + (isMask ? 41.0 : 38.0)), vec2(28.0, 36.0))
                    * (isMask ? smoothstep(298.0, 332.0, orig.x) : 1.0);
        float neckCenterX = pinch.x - (1.0 - wTip) * u_clothPull.x;
        p.x = neckCenterX + (p.x - neckCenterX) * (1.0 - pullMag * (isMask ? 0.24 : 0.22) * wNeck);

        vec2 center = vec2(260.0, isMask ? 260.0 : 265.0) - pull;
        p = center + (p - center) * u_dangleScale;
        p = rotate2d(p, pinch, u_dangleAngle);
        worldPos = u_anchor + (p - pinch) * u_scale;

      } else if (u_mode == 1) {
        // === LOW-ALTITUDE UPRIGHT DANGLING MESH (pinched at crown/collar) ===
        vec2 pinch = u_pinchAnchor;
        float t = clamp((orig.y - pinch.y) / max(120.0, 490.0 - pinch.y), 0.0, 1.0);

        // 1) Independent Left & Right flailing arms pivoting around shoulders
        float armY = smoothstep(isMask ? 234.0 : 232.0, isMask ? 258.0 : 262.0, orig.y)
                   * smoothstep(isMask ? 326.0 : 350.0, isMask ? 304.0 : 316.0, orig.y);
        float wArmL = smoothstep(isMask ? 212.0 : 218.0, isMask ? 186.0 : 184.0, orig.x) * armY;
        float wArmR = smoothstep(isMask ? 296.0 : 294.0, isMask ? 322.0 : 328.0, orig.x) * armY;
        float armFreq = isMask ? 6.8 : 6.5;
        float armAmp = isMask ? 0.135 : 0.13;
        if (wArmL > 0.001) {
          p = mix(p, rotate2d(p, vec2(204.0, 286.0), sin(u_time * armFreq) * armAmp + u_whipBend * 0.0045), wArmL);
        }
        if (wArmR > 0.001) {
          p = mix(p, rotate2d(p, vec2(isMask ? 302.0 : 308.0, 286.0), sin(u_time * armFreq + 2.35) * armAmp + u_whipBend * 0.0045), wArmR);
        }

        // 2) Independent Left & Right dangling legs kicking asynchronously
        float legY = smoothstep(isMask ? 362.0 : 358.0, isMask ? 396.0 : 394.0, orig.y);
        float wLegL = legY * bandX(orig.x, isMask ? 184.0 : 176.0, isMask ? 198.0 : 196.0, 258.0, isMask ? 246.0 : 244.0);
        float wLegR = legY * bandX(orig.x, 250.0, isMask ? 262.0 : 264.0, isMask ? 322.0 : 336.0, isMask ? 308.0 : 314.0);
        float legFreq = isMask ? 6.2 : 6.0;
        float legPivY = isMask ? 374.0 : 372.0;
        if (wLegL > 0.001) {
          p = mix(p, rotate2d(p, vec2(222.0, legPivY), sin(u_time * legFreq) * 0.125 + u_whipBend * 0.005), wLegL);
        }
        if (wLegR > 0.001) {
          p = mix(p, rotate2d(p, vec2(isMask ? 284.0 : 290.0, legPivY), sin(u_time * legFreq + 2.65) * 0.125 + u_whipBend * 0.005), wLegR);
        }

        // 3) Flowing outer hair wings + coat/ribbon tails + quadratic whip lag
        if (isMask) {
          float wHairWings = smoothstep(76.0, 110.0, abs(orig.x - 256.0)) * smoothstep(180.0, 395.0, orig.y);
          p.x += wHairWings * sin(u_time * 3.8 - orig.y * 0.015) * 4.5;
          float wCoatLow = smoothstep(350.0, 442.0, orig.y) * smoothstep(468.0, 448.0, orig.y)
                         * smoothstep(46.0, 74.0, abs(orig.x - 256.0));
          p.x += wCoatLow * (sin(u_time * 5.8 - orig.y * 0.03) * 3.6 + u_whipBend * 0.22);
        } else {
          float wOuter = smoothstep(74.0, 112.0, abs(orig.x - 256.0)) * smoothstep(175.0, 415.0, orig.y);
          p.x += wOuter * (sin(u_time * 4.2 - orig.y * 0.017) * 5.2 + u_whipBend * 0.24);
        }
        p.x += u_whipBend * (t * t);
        p.y += t * 3.0;

        // 4) Natural elastic torso/skirt stretch strictly below chin/neck
        float belowNeck = smoothstep(isMask ? 254.0 : 252.0, 355.0, orig.y);
        p.x -= u_clothPull.x * 0.22 * belowNeck;
        p.y += u_clothPull.y * 0.34 * belowNeck;
        if (isMask) {
          float wTorso = gauss2d(orig, vec2(256.0, 315.0), vec2(74.0, 62.0));
          float pullMagLow = clamp(u_clothPull.y / 32.0 + abs(u_clothPull.x) / 38.0, -0.25, 1.35);
          float torsoCx = 256.0 - u_clothPull.x * 0.22 * belowNeck;
          p.x = torsoCx + (p.x - torsoCx) * (1.0 - pullMagLow * 0.08 * wTorso);
        }

        vec2 center = vec2(256.0, isMask ? 250.0 : 255.0);
        p = center + (p - center) * u_dangleScale;
        p = rotate2d(p, pinch, u_dangleAngle);
        worldPos = u_anchor + (p - pinch) * u_scale;

      } else if (u_mode == 5) {
        // === MID-AIR FREE-FALLING DROP MESH (upward wind billowing & kicking limbs) ===
        float wind = max(0.25, u_clothPull.x);
        float drift = u_clothPull.y;

        // 1) Panicked flailing Left & Right raised arms
        float wArmL = isMask
          ? smoothstep(164.0, 140.0, orig.x) * smoothstep(66.0, 96.0, orig.x) * smoothstep(148.0, 170.0, orig.y) * smoothstep(236.0, 214.0, orig.y)
          : smoothstep(185.0, 145.0, orig.x) * smoothstep(180.0, 215.0, orig.y) * smoothstep(325.0, 290.0, orig.y);
        float wArmR = isMask
          ? smoothstep(336.0, 360.0, orig.x) * smoothstep(428.0, 400.0, orig.x) * smoothstep(134.0, 158.0, orig.y) * smoothstep(228.0, 206.0, orig.y)
          : smoothstep(325.0, 365.0, orig.x) * smoothstep(180.0, 215.0, orig.y) * smoothstep(325.0, 290.0, orig.y);
        float armAmpF = isMask ? 0.115 : 0.11;
        if (wArmL > 0.001) {
          p = mix(p, rotate2d(p, isMask ? vec2(158.0, 224.0) : vec2(182.0, 265.0), sin(u_time * (isMask ? 11.2 : 11.0)) * armAmpF - wind * 0.03), wArmL);
        }
        if (wArmR > 0.001) {
          p = mix(p, rotate2d(p, isMask ? vec2(342.0, 222.0) : vec2(330.0, 265.0), sin(u_time * (isMask ? 11.8 : 11.6) + (isMask ? 2.35 : 2.3)) * armAmpF + wind * 0.03), wArmR);
        }

        // 2) Wind-billowing hair wings / outer scarf ribbons (+ coat-tail separation for precision rig)
        float leftSep = orig.y - (180.0 - orig.x) * 0.65;
        float rightSep = orig.y - (orig.x - 310.0) * 0.55;
        float maskProt = isMask ? (1.0 - gauss2d(orig, vec2(160.0, 102.0), vec2(58.0, 72.0))) : 1.0;
        float wWingL = smoothstep(isMask ? 172.0 : 192.0, isMask ? 120.0 : 130.0, orig.x)
                     * smoothstep(isMask ? 206.0 : 210.0, isMask ? 240.0 : 265.0, orig.y)
                     * smoothstep(isMask ? 344.0 : 430.0, isMask ? 316.0 : 370.0, orig.y) * maskProt;
        float wWingR = smoothstep(isMask ? 338.0 : 320.0, isMask ? 386.0 : 382.0, orig.x)
                     * smoothstep(isMask ? 196.0 : 210.0, isMask ? 232.0 : 265.0, orig.y)
                     * smoothstep(isMask ? 338.0 : 430.0, isMask ? 310.0 : 370.0, orig.y);
        if (wWingL > 0.001) {
          float angWL = isMask
            ? (wind * 0.085 + sin(u_time * 7.6) * (0.042 + wind * 0.022))
            : (wind * 0.095 + sin(u_time * 8.2) * 0.055);
          vec2 pWL = rotate2d(p, isMask ? vec2(172.0, 220.0) : vec2(192.0, 265.0), angWL);
          if (isMask) pWL.y -= sin(u_time * 9.5 - (172.0 - orig.x) * 0.018) * 1.8;
          pWL.x -= drift * 0.9;
          p = mix(p, pWL, wWingL);
        }
        if (wWingR > 0.001) {
          float angWR = isMask
            ? (-wind * 0.085 + sin(u_time * 8.1 + 1.55) * (0.042 + wind * 0.022))
            : (-wind * 0.095 + sin(u_time * 8.6 + 1.6) * 0.055);
          vec2 pWR = rotate2d(p, isMask ? vec2(338.0, 215.0) : vec2(320.0, 265.0), angWR);
          if (isMask) pWR.y -= sin(u_time * 9.5 - (orig.x - 338.0) * 0.018) * 1.8;
          pWR.x -= drift * 0.9;
          p = mix(p, pWR, wWingR);
        }

        if (isMask) {
          float wCoatL = smoothstep(192.0, 158.0, orig.x) * smoothstep(314.0, 336.0, orig.y) * smoothstep(374.0, 348.0, leftSep);
          float wCoatR = smoothstep(308.0, 342.0, orig.x) * smoothstep(306.0, 330.0, orig.y) * smoothstep(374.0, 348.0, rightSep);
          if (wCoatL > 0.001) {
            vec2 pCL = rotate2d(p, vec2(196.0, 320.0), wind * 0.115 + sin(u_time * 12.2) * (0.07 + wind * 0.042));
            pCL.y -= sin(u_time * 14.0 - orig.x * 0.04) * 1.8;
            p = mix(p, pCL, wCoatL);
          }
          if (wCoatR > 0.001) {
            vec2 pCR = rotate2d(p, vec2(308.0, 315.0), -wind * 0.115 + sin(u_time * 12.8 + 2.1) * (0.07 + wind * 0.042));
            pCR.y -= sin(u_time * 14.0 + orig.x * 0.04) * 1.8;
            p = mix(p, pCR, wCoatR);
          }
        }

        // 3) Skirt hem wind ripple
        float wSkirtFall = smoothstep(isMask ? 312.0 : 310.0, isMask ? 348.0 : 355.0, orig.y)
                         * smoothstep(isMask ? 392.0 : 405.0, isMask ? 366.0 : 375.0, orig.y)
                         * bandX(orig.x, isMask ? 156.0 : 155.0, isMask ? 186.0 : 190.0, isMask ? 344.0 : 355.0, isMask ? 314.0 : 320.0);
        p.y -= wSkirtFall * (wind * 2.2 + sin(u_time * 13.0 + orig.x * 0.06) * 1.7);

        // 4) Panicked kicking Left & Right legs
        float wLegL = smoothstep(isMask ? 360.0 : 362.0, isMask ? 386.0 : 392.0, orig.y)
                    * bandX(orig.x, isMask ? 158.0 : 150.0, isMask ? 178.0 : 180.0, isMask ? 252.0 : 256.0, isMask ? 236.0 : 238.0)
                    * (isMask ? smoothstep(352.0, 378.0, leftSep) : 1.0);
        float wLegR = smoothstep(isMask ? 358.0 : 362.0, isMask ? 384.0 : 392.0, orig.y)
                    * bandX(orig.x, 256.0, isMask ? 272.0 : 274.0, isMask ? 362.0 : 365.0, isMask ? 342.0 : 335.0)
                    * (isMask ? smoothstep(352.0, 378.0, rightSep) : 1.0);
        float fallLegFreq = isMask ? 10.6 : 10.5;
        if (wLegL > 0.001) p = mix(p, rotate2d(p, vec2(218.0, isMask ? 366.0 : 370.0), sin(u_time * fallLegFreq) * 0.105), wLegL);
        if (wLegR > 0.001) p = mix(p, rotate2d(p, vec2(isMask ? 290.0 : 294.0, isMask ? 364.0 : 370.0), sin(u_time * fallLegFreq + 2.75) * 0.105), wLegR);

        vec2 pivot = isMask ? vec2(242.0, 222.0) : vec2(256.0, 235.0);
        p = pivot + (p - pivot) * u_dangleScale;
        p = rotate2d(p, pivot, u_dangleAngle);
        worldPos = u_anchor + (p - vec2(256.0, 485.0)) * u_scale;

      } else {
        // === STANDING (mode=0) & SITTING (mode=2) CONTINUOUS LIVE2D DEFORMER ===
        bool isSit = (u_mode == 2);
        vec2 anchorPx = isSit ? vec2(256.0, 486.0) : vec2(256.0, 490.0);

        // 1) Soft-body Mochi Cheek Pinch deformation (precision & calibrated custom packs)
        if ((isMask || u_rigType == 2) && dot(u_cheekPull, u_cheekPull) > 0.0001) {
          float wCheek = gauss2d(orig, u_cheekOrigin, vec2(40.0, 34.0))
                       * smoothstep(isMask ? 262.0 : 278.0, isMask ? 224.0 : 236.0, orig.y)
                       * smoothstep(isMask ? 144.0 : 150.0, isMask ? 174.0 : 180.0, orig.y);
          p += u_cheekPull * wCheek;
        }

        // 2) Smooth 3D spherical Live2D head-turn parallax
        vec2 faceC = isMask ? (isSit ? vec2(240.0, 187.0) : vec2(241.0, 184.0)) : vec2(252.0, 194.0);
        float wFace = gauss2d(orig, faceC, vec2(74.0, isMask ? 52.0 : 54.0));
        float wMask = isMask ? gauss2d(orig, vec2(166.0, 100.0), vec2(56.0, 66.0)) : 0.0;
        float wCrown = gauss2d(orig, isMask ? vec2(248.0, 148.0) : vec2(254.0, 152.0), isMask ? vec2(126.0, 106.0) : vec2(128.0, 108.0))
                     * smoothstep(isMask ? 264.0 : 275.0, isMask ? 198.0 : 205.0, orig.y);
        float wBack = smoothstep(isMask ? 56.0 : 58.0, isMask ? 118.0 : 120.0, abs(orig.x - (isMask ? 246.0 : 254.0)))
                    * smoothstep(isMask ? 268.0 : 278.0, isMask ? 138.0 : 145.0, orig.y) * (1.0 - wMask * 0.85);
        float faceGainX = isMask ? (u_lookX > 0.0 ? 8.4 : 7.0) : 7.6;
        p.x += (wFace * faceGainX + wMask * 0.85 + wCrown * 1.4 - wBack * (isMask ? 2.6 : 2.4)) * u_lookX;
        p.y += (wFace * (isMask ? 3.0 : 2.8) + wMask * 1.2 + wCrown * 1.0) * u_lookY;

        // 3) Flowing outer hair locks & trailing scarf ribbons silk breeze + 2D follow-through
        float wingCx = isMask ? 254.0 : 256.0;
        float wingH = smoothstep(70.0, isMask ? 106.0 : 110.0, abs(orig.x - wingCx));
        float wingSign = sign(orig.x - wingCx);
        if (isMask) {
          float hairEndY = isSit ? 380.0 : 418.0;
          float wHairTip = wingH * smoothstep(172.0, hairEndY - 22.0, orig.y) * smoothstep(hairEndY + 46.0, hairEndY, orig.y);
          float hairWave = sin(u_time * 2.15 - (orig.y - 172.0) * 0.017) * 4.0
                         + sin(u_time * 3.7 - (orig.y - 172.0) * 0.028) * 1.1;
          p.x += wHairTip * (u_hairVec.x * 1.15 + hairWave - u_lookX * 2.4 + wingSign * max(0.0, -u_hairVec.y) * 0.45);
          p.y += wHairTip * clamp(u_hairVec.y, -18.0, 10.0);
        } else {
          float wOuterWave = wingH * smoothstep(175.0, 410.0, orig.y) * smoothstep(465.0, 415.0, orig.y);
          p.x += wOuterWave * (sin(u_time * 2.2 - orig.y * 0.017) * 3.8 + u_hairVec.x * 1.05 - u_lookX * 2.0 + wingSign * max(0.0, -u_hairVec.y) * 0.42);
          p.y += wOuterWave * clamp(u_hairVec.y * 0.85, -16.0, 9.0);
        }

        // 4) Smooth C2 continuous head tilt & bounce around neck pivot
        float neckTrans = smoothstep(isMask ? 258.0 : 266.0, isMask ? 210.0 : 214.0, orig.y);
        float hairTrans = smoothstep(isSit ? 355.0 : 385.0, isMask ? 172.0 : 175.0, orig.y);
        float wHead = mix(neckTrans, hairTrans, isMask ? smoothstep(68.0, 108.0, abs(orig.x - 254.0)) : wingH);
        vec2 neckPivot = isMask ? (isSit ? vec2(246.0, 240.0) : vec2(250.0, 238.0)) : vec2(254.0, 248.0);
        p = rotate2d(p, neckPivot, u_headTilt * wHead);
        p.y += u_headBounceY * wHead;

        if (isSit) {
          // === SITTING MODE: BREATHE STRICTLY ABOVE SEAT + ALTERNATING KNEE-PIVOT LEG SWING ===
          float seatY = isMask ? 374.0 : (u_sitSeatY > 100.0 ? u_sitSeatY : 364.0);
          float aboveSeat = smoothstep(isMask ? 374.0 : (seatY + 6.0), 235.0, orig.y);
          float bodyCx = isMask ? 250.0 : 256.0;
          float chestM = gauss2d(orig, vec2(bodyCx, isMask ? 294.0 : 298.0), vec2(86.0, 64.0));
          float sxUpper = 1.0 + (u_bodyScaleX - 1.0) * aboveSeat + u_breath * 0.012 * chestM;
          p.x = bodyCx + (p.x - bodyCx) * sxUpper;
          p.y = seatY - (seatY - p.y) * mix(1.0, u_bodyScaleY, aboveSeat);
          p.x += u_bodyLean * aboveSeat * 95.0;

          // Outer coat-tails / hip ribbons fluttering softly
          float coatCx = isMask ? 252.0 : 256.0;
          float wCoatSide = smoothstep(isMask ? 326.0 : (seatY - 40.0), isMask ? 392.0 : (seatY + 28.0), orig.y)
                          * smoothstep(isMask ? 452.0 : 462.0, isMask ? 418.0 : 425.0, orig.y)
                          * smoothstep(isMask ? 52.0 : 66.0, isMask ? 82.0 : 98.0, abs(orig.x - coatCx));
          float sitCoatSign = sign(orig.x - coatCx);
          p.x += wCoatSide * (sin(u_time * (isMask ? 2.2 : 2.25) - orig.y * 0.022) * (isMask ? 2.6 : 3.0)
                            + u_coatVec.x * (isMask ? 0.65 : 0.72) + sitCoatSign * max(0.0, -u_coatVec.y) * (isMask ? 0.52 : 0.5));
          p.y += wCoatSide * clamp(u_coatVec.y * (isMask ? 0.72 : 0.75), -14.0, 8.0);

          // Independent Left & Right hanging legs swinging alternately around their knees
          float belowKnee = smoothstep(isMask ? 374.0 : (seatY + 2.0), isMask ? 408.0 : (seatY + 34.0), orig.y);
          float wLegL = belowKnee * bandX(orig.x, isMask ? 186.0 : 182.0, 198.0, isMask ? 256.0 : 258.0, 246.0);
          float wLegR = belowKnee * bandX(orig.x, isMask ? 248.0 : 252.0, isMask ? 258.0 : 264.0, isMask ? 322.0 : 330.0, isMask ? 310.0 : 314.0);
          float angL = sin(u_legPhase) * u_legAmp;
          float angR = sin(u_legPhase + 2.95) * u_legAmp;
          float fwdL = 0.5 + 0.5 * cos(u_legPhase);
          float fwdR = 0.5 + 0.5 * cos(u_legPhase + 2.95);
          float downRatio = isMask
            ? clamp((orig.y - 376.0) / 110.0, 0.0, 1.0)
            : clamp((orig.y - seatY) / max(60.0, 486.0 - seatY), 0.0, 1.0);
          float kneeY = isMask ? 376.0 : (seatY + 4.0);
          if (wLegL > 0.001) {
            vec2 pL = rotate2d(p, vec2(isMask ? 222.0 : 224.0, kneeY), angL);
            pL.y -= fwdL * downRatio * (5.5 * (u_legAmp / 0.115));
            p = mix(p, pL, wLegL);
          }
          if (wLegR > 0.001) {
            vec2 pR = rotate2d(p, vec2(isMask ? 282.0 : 288.0, kneeY), angR);
            pR.y -= fwdR * downRatio * (5.5 * (u_legAmp / 0.115));
            p = mix(p, pR, wLegR);
          }
        } else {
          // === STANDING MODE: FEET LOCKED AT y=490 + SKIRT & COAT-TAIL FLUTTER + BREATHING ===
          float wSkirt = smoothstep(300.0, 385.0, orig.y) * smoothstep(468.0, 430.0, orig.y) * (1.0 - wingH * 0.7);
          p.x += wSkirt * sin(u_time * 2.0 - orig.y * 0.02) * 2.1;

          float wCoatTail = smoothstep(isMask ? 336.0 : 332.0, isMask ? 430.0 : 425.0, orig.y)
                          * smoothstep(482.0, isMask ? 452.0 : 450.0, orig.y)
                          * smoothstep(isMask ? 44.0 : 52.0, isMask ? 74.0 : 86.0, abs(orig.x - 256.0));
          float coatSign = sign(orig.x - 256.0);
          p.x += wCoatTail * (sin(u_time * 2.35 - orig.y * 0.024) * (isMask ? 3.0 : 3.2) + u_coatVec.x * 0.85
                            + coatSign * (u_breath * 1.4 + max(0.0, -u_coatVec.y) * 0.65));
          p.y += wCoatTail * clamp(u_coatVec.y * 0.82, -16.0, 8.0);

          float chestM = gauss2d(orig, vec2(256.0, isMask ? 290.0 : 295.0), vec2(88.0, 68.0));
          float upFromFeet = smoothstep(490.0, isMask ? 350.0 : 340.0, orig.y);
          float sx = 1.0 + (u_bodyScaleX - 1.0) * upFromFeet + u_breath * 0.011 * chestM;
          p.x = 256.0 + (p.x - 256.0) * sx;
          p.y = 490.0 - (490.0 - p.y) * u_bodyScaleY;
          p.x += u_bodyLean * smoothstep(450.0, 215.0, orig.y) * (isMask ? 115.0 : 110.0);

          if (abs(u_airTilt) > 0.0001) {
            p = rotate2d(p, anchorPx, u_airTilt);
          }
        }

        worldPos = u_anchor + (p - anchorPx) * u_scale;
      }

      vec2 clip = (worldPos / u_resolution) * 2.0 - 1.0;
      gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
    }
  `;

  const FRAG_SRC = `#version 300 es
    precision highp float;
    precision highp int;

    in vec2 v_uv;
    out vec4 outColor;

    uniform sampler2D u_texBase;
    uniform sampler2D u_texBlink;
    uniform sampler2D u_texHappy;

    uniform int u_mode;
    uniform int u_rigType;
    uniform int u_layerMode;
    uniform float u_blink;
    uniform float u_happy;
    uniform float u_alpha;
    uniform float u_time;

    // Live eye tracking (standing/sitting irises) & spinning dizzy spirals (high lift)
    uniform float u_lookX;
    uniform float u_lookY;
    uniform float u_dizzySpin;
    uniform vec2 u_eyeL;
    uniform vec2 u_eyeR;
    uniform float u_eyeRad;

    // Warm blushing tint on pinched cheek & cozy dual-cheek nuzzle blush on head-pat
    uniform vec2 u_cheekOrigin;
    uniform float u_cheekBlush;
    uniform float u_patBlush;

    vec2 rotPx(vec2 px, vec2 c, float ang) {
      float cs = cos(ang);
      float sn = sin(ang);
      vec2 d = px - c;
      return c + vec2(d.x * cs - d.y * sn, d.x * sn + d.y * cs);
    }

    vec2 rotEllip(vec2 px, vec2 c, vec2 rad, float ang) {
      vec2 q = (px - c) / rad;
      float cs = cos(ang);
      float sn = sin(ang);
      return c + vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs) * rad;
    }

    // Tint strictly light skin areas (never turn dark hair/outlines pink)
    vec4 applySkinBlush(vec4 col, float bw, vec3 tint, float maxAmt) {
      if (bw <= 0.0001 || col.a <= 0.1) return col;
      vec3 unpremul = col.rgb / max(col.a, 0.001);
      float isSkin = smoothstep(0.68, 0.88, unpremul.r) * smoothstep(0.55, 0.78, unpremul.g);
      col.rgb = mix(unpremul, tint, clamp(bw, 0.0, maxAmt) * isSkin) * col.a;
      return col;
    }

    void main() {
      bool isMask = (u_rigType == 1);

      // === AIRBORNE / LIFTED MODES (4 = high-lift, 5 = falling, 1 = low-lift) ===
      if (u_mode == 4 || u_mode == 5 || u_mode == 1) {
        if (!isMask) {
          outColor = texture(u_texBase, v_uv) * u_alpha;
          return;
        }
        vec2 px = v_uv * 512.0;

        if (u_mode == 4) {
          if (u_layerMode == 2 || u_layerMode == 3) {
            outColor = texture(u_texBase, v_uv) * u_alpha;
            return;
          }
          // Precision High Back-Lift: crisp spinning @_@ spirals + wavy mouth tremor + dizzy blush
          vec2 spL = vec2(166.5, 219.5), radL = vec2(15.6, 16.4);
          vec2 spR = vec2(237.5, 198.0), radR = vec2(16.4, 17.0);
          float dL = length((px - spL) / radL);
          float dR = length((px - spR) / radR);

          vec2 basePx = px;
          vec2 dm = (px - vec2(210.0, 238.0)) / vec2(18.0, 10.0);
          float wMouthH = exp(-dot(dm, dm));
          if (wMouthH > 0.01) {
            basePx.y += sin(u_time * 14.5 + px.x * 0.25) * (0.75 + u_patBlush * 1.0) * wMouthH;
          }

          vec4 col = texture(u_texBase, basePx / 512.0);
          if (dL < 1.05) {
            col = mix(col, texture(u_texBase, rotEllip(px, spL, radL, u_dizzySpin) / 512.0), smoothstep(1.04, 0.90, dL));
          } else if (dR < 1.05) {
            col = mix(col, texture(u_texBase, rotEllip(px, spR, radR, u_dizzySpin * 1.06) / 512.0), smoothstep(1.04, 0.90, dR));
          }

          if (u_patBlush > 0.02) {
            vec2 dBL = (px - vec2(166.0, 240.0)) / vec2(24.0, 15.0);
            vec2 dBR = (px - vec2(242.0, 224.0)) / vec2(24.0, 15.0);
            col = applySkinBlush(col, (exp(-dot(dBL, dBL)) + exp(-dot(dBR, dBR))) * u_patBlush * 0.18, vec3(1.0, 0.44, 0.54), 0.26);
          }
          outColor = col * u_alpha;
          return;
        }

        if (u_mode == 5) {
          // Precision Free-Fall: panicked quivering eyes glancing downward
          vec2 eyeL = vec2(199.3, 179.1), eyeR = vec2(272.0, 174.8);
          vec2 dL = (px - eyeL) / vec2(17.5, 19.0), dR = (px - eyeR) / vec2(17.5, 19.0);
          float wL = exp(-dot(dL, dL)) * smoothstep(eyeL.y - 20.0, eyeL.y - 11.5, px.y) * smoothstep(eyeL.y + 21.0, eyeL.y + 14.0, px.y);
          float wR = exp(-dot(dR, dR)) * smoothstep(eyeR.y - 19.5, eyeR.y - 11.0, px.y) * smoothstep(eyeR.y + 21.0, eyeR.y + 14.0, px.y);
          vec2 panicGaze = vec2(sin(u_time * 16.0) * 1.2 + sin(u_time * 6.8) * 1.0, 2.0 + cos(u_time * 14.0) * 0.8);
          outColor = texture(u_texBase, (px - panicGaze * clamp(wL + wR, 0.0, 1.0)) / 512.0) * u_alpha;
          return;
        }

        // Precision Low-Lift (u_mode == 1): >_< eye squeeze-quiver + chattering mouth + flustered blush
        vec2 samplePx = px;
        float fluster = clamp(0.35 + u_patBlush * 0.65, 0.25, 1.0);
        vec2 eL = (px - vec2(196.0, 178.0)) / vec2(24.0, 18.0);
        vec2 eR = (px - vec2(282.0, 174.0)) / vec2(24.0, 18.0);
        float wEL = exp(-dot(eL, eL)), wER = exp(-dot(eR, eR));
        float sq = sin(u_time * 13.5) * 0.075 * fluster;
        if (wEL > 0.01) samplePx.y = mix(samplePx.y, 178.0 + (px.y - 178.0) * (1.0 + sq), wEL);
        if (wER > 0.01) samplePx.y = mix(samplePx.y, 174.0 + (px.y - 174.0) * (1.0 + sq), wER);

        vec2 mD = (px - vec2(245.0, 214.0)) / vec2(22.0, 13.0);
        float wM = exp(-dot(mD, mD));
        if (wM > 0.01) {
          samplePx.y = mix(samplePx.y, 214.0 + (px.y - 214.0) * (1.0 - sin(u_time * 15.0) * 0.14 * fluster), wM);
        }

        vec4 col = texture(u_texBase, samplePx / 512.0);
        if (u_patBlush > 0.02) {
          vec2 dBL = (px - vec2(194.0, 204.0)) / vec2(26.0, 16.0);
          vec2 dBR = (px - vec2(286.0, 200.0)) / vec2(26.0, 16.0);
          col = applySkinBlush(col, (exp(-dot(dBL, dBL)) + exp(-dot(dBR, dBR))) * u_patBlush * 0.16, vec3(1.0, 0.45, 0.55), 0.24);
        }
        outColor = col * u_alpha;
        return;
      }

      // === STANDING (mode=0) & SITTING (mode=2): UNIFIED GAZE ROLL + BLINK + HAPPY + BLUSH ===
      vec2 baseUv = v_uv;
      if (u_blink < 0.99 && (isMask || (u_rigType == 2 && u_eyeRad > 4.0))) {
        vec2 px = v_uv * 512.0;
        if (isMask) {
          bool isSit = (u_mode == 2);
          vec2 eyeL = isSit ? vec2(203.8, 186.8) : vec2(204.5, 183.5);
          vec2 eyeR = isSit ? vec2(276.0, 183.0) : vec2(277.5, 179.5);
          vec2 dL = (px - eyeL) / vec2(19.5, 22.0);
          vec2 dR = (px - eyeR) / vec2(19.5, 22.0);
          float wL = exp(-dot(dL, dL)) * smoothstep(eyeL.y - 22.5, eyeL.y - 13.5, px.y) * smoothstep(eyeL.y + 25.0, eyeL.y + 17.5, px.y);
          float wR = exp(-dot(dR, dR)) * smoothstep(eyeR.y - 21.5, eyeR.y - 12.5, px.y) * smoothstep(eyeR.y + 25.0, eyeR.y + 17.5, px.y);
          float eyeW = clamp(wL + wR, 0.0, 1.0) * (1.0 - u_blink);
          float gazeXL = u_lookX > 0.0 ? u_lookX * 4.6 : u_lookX * 4.0;
          float gazeXR = u_lookX > 0.0 ? u_lookX * 5.4 : u_lookX * 4.0;
          float gazeY = clamp(u_lookY, -0.85, 0.72) * 2.5;
          vec2 samplePx = px - vec2((gazeXL * wL + gazeXR * wR) * (1.0 - u_blink), gazeY * eyeW);
          if (u_happy > 0.05) {
            float twL = smoothstep(13.5, 8.0, length(samplePx - eyeL)) * u_happy;
            float twR = smoothstep(13.5, 8.0, length(samplePx - eyeR)) * u_happy;
            float starAng = sin(u_time * 7.5) * 0.14;
            if (twL > 0.001) samplePx = mix(samplePx, rotPx(samplePx, eyeL, starAng), twL);
            if (twR > 0.001) samplePx = mix(samplePx, rotPx(samplePx, eyeR, -starAng), twR);
          }
          baseUv = samplePx / 512.0;
        } else {
          vec2 rad = vec2(u_eyeRad, u_eyeRad * 1.12);
          vec2 dL = (px - u_eyeL) / rad;
          vec2 dR = (px - u_eyeR) / rad;
          float wL = exp(-dot(dL, dL)) * smoothstep(u_eyeL.y - rad.y * 1.08, u_eyeL.y - rad.y * 0.62, px.y);
          float wR = exp(-dot(dR, dR)) * smoothstep(u_eyeR.y - rad.y * 1.08, u_eyeR.y - rad.y * 0.62, px.y);
          float wEye = clamp(wL + wR, 0.0, 1.0) * (1.0 - u_blink);
          vec2 gazeShift = vec2(u_lookX * (u_eyeRad * 0.24), clamp(u_lookY, -0.8, 0.7) * (u_eyeRad * 0.14));
          baseUv = (px - gazeShift * wEye) / 512.0;
        }
      }

      vec4 colBase = texture(u_texBase, baseUv);
      vec4 col = colBase;

      if (u_blink > 0.001) {
        vec4 colBlink = texture(u_texBlink, v_uv);
        if (isMask) {
          if (u_blink >= 0.999) {
            col = colBlink;
          } else {
            float wipeY = mix(0.285, 0.425, u_blink);
            col = mix(colBase, colBlink, smoothstep(wipeY + 0.022, wipeY - 0.022, v_uv.y));
          }
        } else {
          col = mix(col, colBlink, smoothstep(0.15, 0.85, u_blink));
        }
      }

      if (u_happy > 0.001) {
        col = mix(col, texture(u_texHappy, baseUv), u_happy);
      }

      if ((isMask || u_rigType == 2) && (u_cheekBlush > 0.005 || u_patBlush > 0.005)) {
        vec2 px = v_uv * 512.0;
        float blushW = 0.0;
        if (u_cheekBlush > 0.005) {
          vec2 d = (px - u_cheekOrigin) / (isMask ? vec2(32.0, 24.0) : vec2(30.0, 22.0));
          blushW += exp(-dot(d, d)) * u_cheekBlush * 0.24;
        }
        if (u_patBlush > 0.005 && (isMask || u_eyeRad > 4.0)) {
          vec2 cL = isMask ? vec2(195.0, (u_mode == 2) ? 210.0 : 206.0) : vec2(u_eyeL.x - 6.0, u_eyeL.y + 28.0);
          vec2 cR = isMask ? vec2(289.0, (u_mode == 2) ? 210.0 : 206.0) : vec2(u_eyeR.x + 6.0, u_eyeR.y + 28.0);
          vec2 bRad = vec2(26.0, isMask ? 17.0 : 16.0);
          vec2 dBL = (px - cL) / bRad;
          vec2 dBR = (px - cR) / bRad;
          blushW += (exp(-dot(dBL, dBL)) + exp(-dot(dBR, dBR))) * u_patBlush * (isMask ? 0.21 : 0.20);
        }
        col = applySkinBlush(col, blushW, vec3(1.0, 0.48, 0.56), isMask ? 0.36 : 0.30);
      }

      outColor = col * u_alpha;
    }
  `;

  function createProgramForGl(gl) {
    function compile(type, src) {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        throw new Error(`Shader compile error: ${gl.getShaderInfoLog(sh)}`);
      }
      return sh;
    }
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT_SRC));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG_SRC));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Program link error: ${gl.getProgramInfoLog(prog)}`);
    }
    return prog;
  }

  root.ChibiShaders = { VERT_SRC, FRAG_SRC, createProgram: createProgramForGl };
})(window);
