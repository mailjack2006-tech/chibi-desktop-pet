// WebGL2 ES 3.00 Unified Parameterized Live2D & Clean Universal Sprite Shaders
// Serves precision_9pose (rigType=1, mask_girl precision Live2D), parametric_9pose (rigType=3, adjustable proportion-independent Live2D), custom_calibrated (rigType=2, clean whole-body + calibrated eye/cheek), and generic (rigType=0, clean zero-jelly whole-body sprite physics).
(function (root) {
  'use strict';

  const VERT_SRC = `#version 300 es
    precision highp float;
    precision highp int;

    in vec2 a_uv;
    out vec2 v_uv;

    uniform vec2 u_resolution;
    uniform vec2 u_anchor;      // world CSS position of feet (mode=0/2/5) or pinch (mode=1/4)
    uniform vec2 u_standAnchor; // sprite-space feet/sit anchor (default 256,490 standing / 256,486 sitting)
    uniform float u_scale;      // displaySize / 512.0
    uniform int u_mode;         // 0 = standing, 1 = low-lift, 2 = sitting, 4 = high-lift, 5 = falling
    uniform int u_rigType;      // 1 = mask_girl_full (precision), 3 = parametric_9pose, 2 = custom_calibrated, 0 = generic
    uniform int u_layerMode;    // 0 = single-layer, 1 = layered body+legs (with head), 2 = layered armL, 3 = layered armR, 4 = layered head+hair, 5 = layered body+legs (head split out), 6 = layered rigid mask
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

    // Parametric adjustable Live2D rig uniforms (used strictly when u_rigType == 3)
    uniform vec4 u_rigFlagsA;   // headTurn, headTilt, hairSway, skirtFlutter
    uniform vec4 u_rigFlagsB;   // sitLegSwing, lowArmSwing, lowLegKick, highClothPull
    uniform vec4 u_rigFlagsC;   // highArmSwing, highLegSwing, highHairSway, highDizzySpin
    uniform vec4 u_rigFlagsD;   // fallMotion, 0, 0, 0
    uniform vec4 u_pFace;       // mode 0/2: faceCx, faceCy, radX, radY | mode 1: headCx, headCy, torsoY, bodyCx | mode 4: headCx, headCy, bodyCx, bodyCy | mode 5: pivotX, pivotY, bodyCx, faceCy
    uniform vec4 u_pNeck;       // mode 0/2: neckPx, neckPy, neckBand, chestY | mode 1: neckY, torsoY, hairTopY, hairBotY | mode 4: coneY, coneL, coneR, highFeetY | mode 5: hairTopY, hairBotY, skirtTopY, skirtBotY
    uniform vec4 u_pHair;       // mode 0/1/2/5: hairCx, innerW, outerW, topY_or_amp | mode 4: hairMaxX, hairTopY, hairBotY, hairAmp
    uniform vec4 u_pHair2;      // mode 0/2: hairBotY, hairAmp, skirtTopY, skirtBotY | mode 1: skirtTopY, skirtBotY, skirtAmp, neckBand | mode 4: collarProtX, collarProtY, 0, 0 | mode 5: skirtAmp, 0, 0, 0
    uniform vec4 u_pBody;       // mode 0/2: bodyCx, skirtAmp, seatY, kneeY | mode 1: legTopY, legPivY, armLSplitX, armRSplitX | mode 4/5: legTopY, legPivY, 0, 0
    uniform vec4 u_pLegsA;      // legLeftMinX, legLeftPivotX, legSplitX, legRightPivotX
    uniform vec4 u_pLegsB;      // legRightMaxX, 0, 0, 0
    uniform vec4 u_pArms;       // armLPivX, armLPivY, armRPivX, armRPivY
    uniform vec4 u_pArms2;      // mode 5: armLMinX, armLMaxX, armLMinY, armLMaxY
    uniform vec4 u_pExtraA;     // mode 5: armRMinX, armRMaxX, armRMinY, armRMaxY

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

    float safeSmooth(float lo, float hi, float x) {
      return smoothstep(lo, max(lo + 0.001, hi), x);
    }

    float invSmooth(float hi, float lo, float x) {
      return 1.0 - smoothstep(lo, max(lo + 0.001, hi), x);
    }

    // Smooth rectangular box mask: smoothstep ramps on [l0..l1] rising and [r0..r1] falling (r0 > r1)
    float bandX(float x, float l0, float l1, float r0, float r1) {
      return safeSmooth(l0, l1, x) * invSmooth(r0, r1, x);
    }

    void main() {
      v_uv = a_uv;
      vec2 orig = a_uv * 512.0;
      vec2 p = orig;
      bool isMask = (u_rigType == 1);
      bool isParam = (u_rigType == 3);
      vec2 worldPos;

      if (u_mode == 4) {
        if (!isMask && !isParam) {
          // Universal flat-sprite high-lift: clean rigid pendulum + uniform elastic pop anchored at pinch (zero limb slicing!)
          vec2 pinch = u_pinchAnchor;
          p = pinch + (p - pinch) * u_dangleScale;
          p = rotate2d(p, pinch, u_dangleAngle);
          worldPos = u_anchor + (p - pinch) * u_scale;
        } else if (isParam) {
          // === PARAMETRIC HIGH-ALTITUDE BACK-LIFTED LIVE2D MESH (u_rigType == 3) ===
          vec2 pinch = u_pinchAnchor;
          float highFeetY = max(pinch.y + 120.0, u_pNeck.w);
          float t = clamp((orig.y - pinch.y) / max(120.0, highFeetY - pinch.y), 0.0, 1.0);
          float sharedArm = sin(u_time * 3.5) * 0.09 + u_whipBend * 0.0062;
          vec2 armLPiv = u_pArms.xy;
          vec2 armRPiv = u_pArms.zw;
          vec2 headC = u_pFace.xy;
          vec2 bodyC = u_pFace.zw;

          if (u_layerMode == 2) {
            if (u_rigFlagsC.x > 0.5) {
              float wSwingL = smoothstep(armLPiv.y - 4.0, armLPiv.y + 22.0, orig.y);
              if (wSwingL > 0.001) {
                p = mix(p, rotate2d(p, armLPiv, sharedArm + sin(u_time * 4.5 + 0.35) * 0.075), wSwingL);
              }
            }
          } else if (u_layerMode == 3) {
            if (u_rigFlagsC.x > 0.5) {
              float wSwingR = smoothstep(armRPiv.y - 4.0, armRPiv.y + 24.0, orig.y);
              if (wSwingR > 0.001) {
                p = mix(p, rotate2d(p, armRPiv, sharedArm + sin(u_time * 4.9 - 0.85) * 0.075), wSwingR);
              }
            }
          } else if (u_layerMode == 4) {
            if (u_rigFlagsC.z > 0.5 && u_pHair.w > 0.01) {
              float collarProtect = 1.0 - smoothstep(u_pHair2.x - 8.0, u_pHair2.x + 8.0, orig.x)
                                  * invSmooth(u_pHair2.y + 8.0, u_pHair2.y - 6.0, orig.y);
              float hairMaxX = u_pHair.x;
              float wHair = invSmooth(hairMaxX, max(20.0, hairMaxX - 70.0), orig.x)
                          * safeSmooth(u_pHair.y, u_pHair.z, orig.y)
                          * collarProtect;
              p.x += wHair * sin(u_time * 3.3 - orig.y * 0.016) * (u_pHair.w * 1.45);
            }
          } else if (u_layerMode == 6) {
            float accSway = sin(u_time * 3.4 - 0.55) * 0.042 + clamp(u_whipBend * 0.0022, -0.065, 0.065);
            p = rotate2d(p, headC, accSway);
          } else {
            if (u_layerMode == 0 && u_rigFlagsC.x > 0.5) {
              float wArmL = smoothstep(armLPiv.y - 8.0, armLPiv.y + 22.0, orig.y)
                          * invSmooth(armLPiv.y + 115.0, armLPiv.y + 82.0, orig.y)
                          * bandX(orig.x, armLPiv.x - 36.0, armLPiv.x - 18.0, armLPiv.x + 34.0, armLPiv.x + 18.0);
              float wArmR = smoothstep(armRPiv.y - 8.0, armRPiv.y + 22.0, orig.y)
                          * invSmooth(armRPiv.y + 115.0, armRPiv.y + 82.0, orig.y)
                          * bandX(orig.x, armRPiv.x - 34.0, armRPiv.x - 18.0, armRPiv.x + 36.0, armRPiv.x + 18.0);
              if (wArmL > 0.001) {
                p = mix(p, rotate2d(p, armLPiv, sharedArm + sin(u_time * 4.5 + 0.35) * 0.075), wArmL);
              }
              if (wArmR > 0.001) {
                p = mix(p, rotate2d(p, armRPiv, sharedArm + sin(u_time * 4.9 - 0.85) * 0.075), wArmR);
              }
            }

            if (u_rigFlagsC.y > 0.5) {
              float legTopY = u_pBody.x;
              float legPivY = u_pBody.y;
              float legSpan = max(28.0, highFeetY - legTopY);
              float legY = smoothstep(legTopY - 2.0, legTopY + min(30.0, legSpan * 0.36), orig.y);
              float lMin = u_pLegsA.x;
              float lPiv = u_pLegsA.y;
              float lSplit = u_pLegsA.z;
              float rPiv = u_pLegsA.w;
              float rMax = u_pLegsB.x;
              float wLegL = legY * bandX(orig.x, lMin - 10.0, lMin + 4.0, lSplit + 5.0, lSplit - 5.0);
              float wLegR = legY * bandX(orig.x, lSplit - 5.0, lSplit + 5.0, rMax + 10.0, rMax - 4.0);
              float sharedLeg = sin(u_time * 3.6) * 0.088 + u_whipBend * 0.0052;
              if (wLegL > 0.001) {
                p = mix(p, rotate2d(p, vec2(lPiv, legPivY), sharedLeg + sin(u_time * 4.4 + 0.25) * 0.042), wLegL);
              }
              if (wLegR > 0.001) {
                p = mix(p, rotate2d(p, vec2(rPiv, legPivY), sharedLeg + sin(u_time * 4.4 - 0.55) * 0.042), wLegR);
              }
            }

            if (u_layerMode != 5 && u_rigFlagsC.z > 0.5 && u_pHair.w > 0.01) {
              float hairMaxX = u_pHair.x;
              float wHair = invSmooth(hairMaxX, max(20.0, hairMaxX - 70.0), orig.x)
                          * safeSmooth(u_pHair.y, u_pHair.z, orig.y);
              p.x += wHair * sin(u_time * 3.3 - orig.y * 0.016) * (u_pHair.w * 1.45);
            }
          }

          if (u_layerMode == 6) {
            float tAcc = clamp((headC.y - pinch.y) / max(120.0, highFeetY - pinch.y), 0.0, 1.0);
            p.x += u_whipBend * (tAcc * tAcc);
            p.y += 2.2 + sin(u_time * 3.1) * 2.0;
          } else {
            p.x += u_whipBend * (t * t);
            float wHeadSag = gauss2d(orig, headC, vec2(95.0, 85.0));
            p.y += wHeadSag * (2.2 + sin(u_time * 3.1) * 2.0);
          }

          vec2 pull = (u_rigFlagsB.w > 0.5) ? vec2(u_clothPull.x, -u_clothPull.y) : vec2(0.0);
          if (u_layerMode == 4 || u_layerMode == 6) {
            p -= pull;
          } else if (u_rigFlagsB.w > 0.5) {
            float coneY = max(48.0, u_pNeck.x);
            float coneL = max(24.0, u_pNeck.y);
            float coneR = max(24.0, u_pNeck.z);
            float vertCone = invSmooth(pinch.y + coneY, pinch.y, orig.y);
            float horizCone = bandX(orig.x, pinch.x - coneL, pinch.x - 2.0, pinch.x + coneR, pinch.x + 6.0);
            float wTip = clamp(max(pow(clamp(vertCone * horizCone, 0.0, 1.0), 0.72), gauss2d(orig, pinch, vec2(22.0, 26.0))), 0.0, 1.0);
            p -= (1.0 - wTip) * pull;

            float pullMag = clamp(u_clothPull.y / 32.0 + abs(u_clothPull.x) / 38.0, -0.25, 1.35);
            float wNeck = gauss2d(orig, vec2(pinch.x + 4.0, pinch.y + coneY * 0.36), vec2(28.0, 36.0))
                        * safeSmooth(pinch.x - coneL, pinch.x - 10.0, orig.x);
            float neckCenterX = pinch.x - (1.0 - wTip) * u_clothPull.x;
            p.x = neckCenterX + (p.x - neckCenterX) * (1.0 - pullMag * 0.24 * wNeck);
          }

          vec2 center = bodyC - pull;
          p = center + (p - center) * u_dangleScale;
          p = rotate2d(p, pinch, u_dangleAngle);
          worldPos = u_anchor + (p - pinch) * u_scale;
        } else {
        // === HIGH-ALTITUDE BACK-LIFTED LIMP DROOP (glued 100% under cursor at pinch anchor) ===
        // Supports independent multi-layer passes:
        //   0 = single-layer fallback, 1 = layered body+legs (with head), 2 = armL, 3 = armR,
        //   4 = layered head+braid+hair (uniform -pull & pendulum only: wTip=0, wNeck=0),
        //   5 = layered body+legs without head (coat peak wTip/wNeck stretch only),
        //   6 = layered rigid white mask (pivot-locked micro-pendulum, zero warp)
        vec2 pinch = vec2(348.0, 171.0);
        float t = clamp((orig.y - pinch.y) / max(120.0, 466.0 - pinch.y), 0.0, 1.0);
        float sharedArm = sin(u_time * 3.5) * 0.09 + u_whipBend * 0.0062;

        if (u_layerMode == 2) {
          // Layered Left Arm pass: pinned smoothly at shoulder under collar, swinging cleanly over hair
          float wSwingL = smoothstep(306.0, 332.0, orig.y);
          if (wSwingL > 0.001) {
            p = mix(p, rotate2d(p, vec2(224.0, 310.0), sharedArm + sin(u_time * 4.5 + 0.35) * 0.075), wSwingL);
          }
        } else if (u_layerMode == 3) {
          // Layered Right Arm + Tassel pass: independent shoulder swing in front of body & left leg (zero leg distortion!)
          float wSwingR = smoothstep(298.0, 326.0, orig.y);
          if (wSwingR > 0.001) {
            p = mix(p, rotate2d(p, vec2(290.0, 302.0), sharedArm + sin(u_time * 4.9 - 0.85) * 0.075), wSwingR);
          }
        } else if (u_layerMode == 4) {
          // Layered Head + Braid + Long Hair pass:
          // Gentle free-hanging hair curtain sway only (protecting left collar seam so zero gap/overlap!)
          float collarProtect = 1.0 - smoothstep(168.0, 184.0, orig.x) * invSmooth(334.0, 320.0, orig.y);
          float wHair = invSmooth(235.0, 165.0, orig.x)
                      * smoothstep(200.0, 405.0, orig.y)
                      * collarProtect;
          p.x += wHair * sin(u_time * 3.3 - orig.y * 0.016) * 6.0;
        } else if (u_layerMode == 6) {
          // Layered Rigid White Mask pass: rigid body around temple attachment pivot (zero rubber warp)
          vec2 maskPivot = vec2(142.0, 128.0);
          float maskSway = sin(u_time * 3.4 - 0.55) * 0.042 + clamp(u_whipBend * 0.0022, -0.065, 0.065);
          p = rotate2d(p, maskPivot, maskSway);
        } else {
          if (u_layerMode == 0) {
            // Single-layer fallback (for characters without split arm layers): cap y cleanly below hands
            float armCapY = invSmooth(404.0, 372.0, orig.y);
            float wArmL = smoothstep(292.0, 326.0, orig.y) * armCapY
                        * bandX(orig.x, 188.0, 206.0, 258.0, 242.0);
            float wArmR = smoothstep(290.0, 324.0, orig.y) * armCapY
                        * bandX(orig.x, 252.0, 268.0, 308.0, 292.0);
            if (wArmL > 0.001) {
              p = mix(p, rotate2d(p, vec2(228.0, 302.0), sharedArm + sin(u_time * 4.5 + 0.35) * 0.075), wArmL);
            }
            if (wArmR > 0.001) {
              p = mix(p, rotate2d(p, vec2(284.0, 302.0), sharedArm + sin(u_time * 4.9 - 0.85) * 0.075), wArmR);
            }
          }

          // Coupled-pendulum Left & Right dangling legs with smooth, grid-safe ramps inside transparent gaps
          float legTop0 = 340.0;
          float legTop1 = 376.0;
          float wLegL = smoothstep(legTop0, legTop1, orig.y)
                      * bandX(orig.x, 293.0, 307.0, 362.0, 349.0);
          float wLegR = smoothstep(legTop0, legTop1, orig.y)
                      * bandX(orig.x, 350.0, 363.0, 426.0, 410.0);
          float sharedLeg = sin(u_time * 3.6) * 0.088 + u_whipBend * 0.0052;
          if (wLegL > 0.001) {
            p = mix(p, rotate2d(p, vec2(330.0, 348.0), sharedLeg + sin(u_time * 4.4 + 0.25) * 0.042), wLegL);
          }
          if (wLegR > 0.001) {
            p = mix(p, rotate2d(p, vec2(384.0, 348.0), sharedLeg + sin(u_time * 4.4 - 0.55) * 0.042), wLegR);
          }

          // Draping hair curtain (only when head/hair is NOT split into layerMode == 4)
          if (u_layerMode != 5) {
            float wHair = invSmooth(235.0, 165.0, orig.x)
                        * smoothstep(200.0, 405.0, orig.y);
            p.x += wHair * sin(u_time * 3.3 - orig.y * 0.016) * 6.0;
          }
          // Trailing back coat/scarf sway (cap strictly to coat-tail above y=394 so right leg stays rigid!)
          float wBack = smoothstep(406.0, 426.0, orig.x)
                      * smoothstep(255.0, 345.0, orig.y)
                      * invSmooth(398.0, 372.0, orig.y);
          p.x += wBack * (sin(u_time * 4.6 - orig.y * 0.025) * 4.5 + u_whipBend * 0.22);
        }

        // Shared body whip, head sag, elastic cloth pull, squash & global pendulum (keeps shoulders & neck 100% locked!)
        if (u_layerMode == 6) {
          // Evaluate whip & head sag uniformly at maskPivot so rigid mask tracks head 1:1 with zero shear
          vec2 maskPivot = vec2(142.0, 128.0);
          float tMask = clamp((maskPivot.y - pinch.y) / max(120.0, 466.0 - pinch.y), 0.0, 1.0);
          p.x += u_whipBend * (tMask * tMask);
          float wHeadSagMask = gauss2d(maskPivot, vec2(215.0, 210.0), vec2(95.0, 85.0));
          p.y += wHeadSagMask * (2.2 + sin(u_time * 3.1) * 2.0);
        } else {
          p.x += u_whipBend * (t * t);

          float wHeadSag = gauss2d(orig, vec2(215.0, 210.0), vec2(95.0, 85.0));
          p.y += wHeadSag * (2.2 + sin(u_time * 3.1) * 2.0);
        }

        vec2 pull = vec2(u_clothPull.x, -u_clothPull.y);
        if (u_layerMode == 4 || u_layerMode == 6) {
          // Head/hair & rigid mask layers: strictly uniform translation (-pull), wTip = 0, wNeck = 0 (zero coat-peak deformation!)
          p -= pull;
        } else {
          float vertCone = invSmooth(pinch.y + 114.0, pinch.y, orig.y);
          float horizCone = bandX(orig.x, pinch.x - 54.0, pinch.x - 2.0, pinch.x + 84.0, pinch.x + 6.0);
          float wTip = clamp(max(pow(clamp(vertCone * horizCone, 0.0, 1.0), 0.72), gauss2d(orig, pinch, vec2(22.0, 26.0))), 0.0, 1.0);

          p -= (1.0 - wTip) * pull;

          float pullMag = clamp(u_clothPull.y / 32.0 + abs(u_clothPull.x) / 38.0, -0.25, 1.35);
          float wNeck = gauss2d(orig, vec2(pinch.x + 4.0, pinch.y + 41.0), vec2(28.0, 36.0))
                      * smoothstep(298.0, 332.0, orig.x);
          float neckCenterX = pinch.x - (1.0 - wTip) * u_clothPull.x;
          p.x = neckCenterX + (p.x - neckCenterX) * (1.0 - pullMag * 0.24 * wNeck);
        }

        vec2 center = vec2(260.0, 260.0) - pull;
        p = center + (p - center) * u_dangleScale;
        p = rotate2d(p, pinch, u_dangleAngle);
        worldPos = u_anchor + (p - pinch) * u_scale;
        }

      } else if (u_mode == 1) {
        if (!isMask && !isParam) {
          // Universal flat-sprite low-lift: clean rigid pendulum + uniform elastic pop anchored at pinch (zero jelly/flicker!)
          vec2 pinch = u_pinchAnchor;
          p = pinch + (p - pinch) * u_dangleScale;
          p = rotate2d(p, pinch, u_dangleAngle);
          worldPos = u_anchor + (p - pinch) * u_scale;
        } else if (isParam) {
          // === PARAMETRIC LOW-ALTITUDE UPRIGHT DANGLING MESH (u_rigType == 3) ===
          vec2 pinch = u_pinchAnchor;
          float feetRefY = (u_standAnchor.y > 100.0) ? u_standAnchor.y : 490.0;
          float t = clamp((orig.y - pinch.y) / max(120.0, feetRefY - pinch.y), 0.0, 1.0);
          float armFreq = 6.8;
          float armAmp = 0.135;
          vec2 armLPiv = u_pArms.xy;
          vec2 armRPiv = u_pArms.zw;
          float armLSplit = u_pBody.z;
          float armRSplit = u_pBody.w;

          if (u_layerMode == 2) {
            if (u_rigFlagsB.y > 0.5) {
              float wSwingL = invSmooth(armLSplit + 6.0, armLSplit - 24.0, orig.x);
              if (wSwingL > 0.001) {
                p = mix(p, rotate2d(p, armLPiv, sin(u_time * armFreq) * armAmp + u_whipBend * 0.0045), wSwingL);
              }
            }
          } else if (u_layerMode == 3) {
            if (u_rigFlagsB.y > 0.5) {
              float wSwingR = smoothstep(armRSplit - 6.0, armRSplit + 24.0, orig.x);
              if (wSwingR > 0.001) {
                p = mix(p, rotate2d(p, armRPiv, sin(u_time * armFreq + 2.35) * armAmp + u_whipBend * 0.0045), wSwingR);
              }
            }
          } else {
            if (u_layerMode == 0 && u_rigFlagsB.y > 0.5) {
              float armY = smoothstep(armLPiv.y - 46.0, armLPiv.y - 20.0, orig.y)
                         * invSmooth(armLPiv.y + 46.0, armLPiv.y + 22.0, orig.y);
              float wArmL = invSmooth(armLSplit + 4.0, armLSplit - 24.0, orig.x) * armY;
              float wArmR = smoothstep(armRSplit - 4.0, armRSplit + 24.0, orig.x) * armY;
              if (wArmL > 0.001) {
                p = mix(p, rotate2d(p, armLPiv, sin(u_time * armFreq) * armAmp + u_whipBend * 0.0045), wArmL);
              }
              if (wArmR > 0.001) {
                p = mix(p, rotate2d(p, armRPiv, sin(u_time * armFreq + 2.35) * armAmp + u_whipBend * 0.0045), wArmR);
              }
            }

            if (u_rigFlagsB.z > 0.5) {
              float legTopY = u_pBody.x;
              float legPivY = u_pBody.y;
              float legSpan = max(24.0, feetRefY - legTopY);
              float legY = smoothstep(legTopY - 2.0, legTopY + min(26.0, legSpan * 0.42), orig.y);
              float lMin = u_pLegsA.x;
              float lPiv = u_pLegsA.y;
              float lSplit = u_pLegsA.z;
              float rPiv = u_pLegsA.w;
              float rMax = u_pLegsB.x;
              float wLegL = legY * bandX(orig.x, lMin - 10.0, lMin + 4.0, lSplit + 5.0, lSplit - 5.0);
              float wLegR = legY * bandX(orig.x, lSplit - 5.0, lSplit + 5.0, rMax + 10.0, rMax - 4.0);
              float legFreq = 6.2;
              if (wLegL > 0.001) {
                p = mix(p, rotate2d(p, vec2(lPiv, legPivY), sin(u_time * legFreq) * 0.125 + u_whipBend * 0.005), wLegL);
              }
              if (wLegR > 0.001) {
                p = mix(p, rotate2d(p, vec2(rPiv, legPivY), sin(u_time * legFreq + 2.65) * 0.125 + u_whipBend * 0.005), wLegR);
              }
            }

            if (u_rigFlagsA.z > 0.5 && u_pHair.w > 0.01) {
              float wHairWings = safeSmooth(u_pHair.y, u_pHair.z, abs(orig.x - u_pHair.x))
                               * safeSmooth(u_pNeck.z, u_pNeck.w, orig.y)
                               * invSmooth(u_pNeck.w + 40.0, u_pNeck.w, orig.y);
              p.x += wHairWings * sin(u_time * 3.8 - orig.y * 0.015) * (u_pHair.w * 1.12);
            }
            if (u_rigFlagsA.w > 0.5 && u_pHair2.z > 0.01) {
              float skTop = u_pHair2.x;
              float skBot = u_pHair2.y;
              float wCoatLow = safeSmooth(skTop, skBot, orig.y)
                             * invSmooth(skBot + 30.0, skBot, orig.y)
                             * smoothstep(44.0, 74.0, abs(orig.x - u_pFace.w));
              p.x += wCoatLow * (sin(u_time * 5.8 - orig.y * 0.03) * (u_pHair2.z * 1.45) + u_whipBend * 0.22);
            }
          }

          p.x += u_whipBend * (t * t);
          p.y += t * 3.0;

          float neckYLow = u_pNeck.x;
          float torsoYLow = u_pNeck.y;
          float bodyCxLow = u_pFace.w;
          float belowNeck = safeSmooth(neckYLow - 8.0, torsoYLow + 35.0, orig.y);
          p.x -= u_clothPull.x * 0.22 * belowNeck;
          p.y += u_clothPull.y * 0.34 * belowNeck;
          float wTorso = gauss2d(orig, vec2(bodyCxLow, torsoYLow), vec2(74.0, 62.0));
          float pullMagLow = clamp(u_clothPull.y / 32.0 + abs(u_clothPull.x) / 38.0, -0.25, 1.35);
          float torsoCx = bodyCxLow - u_clothPull.x * 0.22 * belowNeck;
          p.x = torsoCx + (p.x - torsoCx) * (1.0 - pullMagLow * 0.08 * wTorso);

          vec2 center = vec2(bodyCxLow, clamp(u_pFace.y + 44.0, 140.0, 340.0));
          p = center + (p - center) * u_dangleScale;
          p = rotate2d(p, pinch, u_dangleAngle);
          worldPos = u_anchor + (p - pinch) * u_scale;
        } else {
        // === LOW-ALTITUDE UPRIGHT DANGLING MESH (pinched at crown/collar) ===
        // Supports independent multi-layer passes (u_layerMode: 1=body+legs, 2=armL, 3=armR) and 0=single-layer fallback.
        vec2 pinch = u_pinchAnchor;
        float t = clamp((orig.y - pinch.y) / max(120.0, 490.0 - pinch.y), 0.0, 1.0);
        float armFreq = 6.8;
        float armAmp = 0.135;

        if (u_layerMode == 2) {
          // Layered Left Arm pass: pinned smoothly at shoulder under front hair/collar, swinging cleanly over long hair
          float wSwingL = invSmooth(213.0, 182.0, orig.x);
          if (wSwingL > 0.001) {
            p = mix(p, rotate2d(p, vec2(204.0, 294.0), sin(u_time * armFreq) * armAmp + u_whipBend * 0.0045), wSwingL);
          }
        } else if (u_layerMode == 3) {
          // Layered Right Arm + Tassel pass: independent shoulder swing over long hair (zero hair jelly!)
          float wSwingR = smoothstep(298.0, 328.0, orig.x);
          if (wSwingR > 0.001) {
            p = mix(p, rotate2d(p, vec2(306.0, 290.0), sin(u_time * armFreq + 2.35) * armAmp + u_whipBend * 0.0045), wSwingR);
          }
        } else {
          if (u_layerMode == 0) {
            // Single-layer fallback (for characters without split arm layers)
            float armY = smoothstep(234.0, 258.0, orig.y)
                       * invSmooth(326.0, 304.0, orig.y);
            float wArmL = invSmooth(212.0, 186.0, orig.x) * armY;
            float wArmR = smoothstep(296.0, 322.0, orig.x) * armY;
            if (wArmL > 0.001) {
              p = mix(p, rotate2d(p, vec2(204.0, 286.0), sin(u_time * armFreq) * armAmp + u_whipBend * 0.0045), wArmL);
            }
            if (wArmR > 0.001) {
              p = mix(p, rotate2d(p, vec2(302.0, 286.0), sin(u_time * armFreq + 2.35) * armAmp + u_whipBend * 0.0045), wArmR);
            }
          }

          // 2) Independent Left & Right dangling legs kicking asynchronously
          float legY = smoothstep(362.0, 396.0, orig.y);
          float wLegL = legY * bandX(orig.x, 184.0, 198.0, 258.0, 246.0);
          float wLegR = legY * bandX(orig.x, 250.0, 262.0, 322.0, 308.0);
          float legFreq = 6.2;
          float legPivY = 374.0;
          if (wLegL > 0.001) {
            p = mix(p, rotate2d(p, vec2(222.0, legPivY), sin(u_time * legFreq) * 0.125 + u_whipBend * 0.005), wLegL);
          }
          if (wLegR > 0.001) {
            p = mix(p, rotate2d(p, vec2(284.0, legPivY), sin(u_time * legFreq + 2.65) * 0.125 + u_whipBend * 0.005), wLegR);
          }

          // 3) Flowing outer hair wings + coat/ribbon tails (body pass only; zero arm drag!)
          float wHairWings = smoothstep(76.0, 110.0, abs(orig.x - 256.0)) * smoothstep(180.0, 395.0, orig.y);
          p.x += wHairWings * sin(u_time * 3.8 - orig.y * 0.015) * 4.5;
          float wCoatLow = smoothstep(350.0, 442.0, orig.y) * invSmooth(468.0, 448.0, orig.y)
                         * smoothstep(46.0, 74.0, abs(orig.x - 256.0));
          p.x += wCoatLow * (sin(u_time * 5.8 - orig.y * 0.03) * 3.6 + u_whipBend * 0.22);
        }

        // Shared quadratic whip lag + elastic torso/skirt stretch + scale + global pendulum (keeps shoulders 100% locked!)
        p.x += u_whipBend * (t * t);
        p.y += t * 3.0;

        float belowNeck = smoothstep(254.0, 355.0, orig.y);
        p.x -= u_clothPull.x * 0.22 * belowNeck;
        p.y += u_clothPull.y * 0.34 * belowNeck;
        float wTorso = gauss2d(orig, vec2(256.0, 315.0), vec2(74.0, 62.0));
        float pullMagLow = clamp(u_clothPull.y / 32.0 + abs(u_clothPull.x) / 38.0, -0.25, 1.35);
        float torsoCx = 256.0 - u_clothPull.x * 0.22 * belowNeck;
        p.x = torsoCx + (p.x - torsoCx) * (1.0 - pullMagLow * 0.08 * wTorso);

        vec2 center = vec2(256.0, 250.0);
        p = center + (p - center) * u_dangleScale;
        p = rotate2d(p, pinch, u_dangleAngle);
        worldPos = u_anchor + (p - pinch) * u_scale;
        }

      } else if (u_mode == 5) {
        if (!isMask && !isParam) {
          // Universal flat-sprite free-fall: clean rigid air-righting tilt + uniform elastic squash-stretch
          vec2 fallAnchor = (u_standAnchor.y > 10.0) ? u_standAnchor : vec2(256.0, 490.0);
          vec2 pivot = vec2(fallAnchor.x, 256.0);
          p = pivot + (p - pivot) * u_dangleScale;
          p = rotate2d(p, pivot, u_dangleAngle);
          worldPos = u_anchor + (p - fallAnchor) * u_scale;
        } else if (isParam) {
          // === PARAMETRIC MID-AIR FREE-FALLING MESH (u_rigType == 3) ===
          vec2 fallAnchor = (u_standAnchor.y > 10.0) ? u_standAnchor : vec2(256.0, 485.0);
          vec2 pivot = u_pFace.xy;

          if (u_rigFlagsD.x > 0.5) {
            float wind = max(0.25, u_clothPull.x);
            float drift = u_clothPull.y;

            // 1) Panicked flailing Left & Right raised arms
            float wArmL = bandX(orig.x, u_pArms2.x - 10.0, u_pArms2.x + 12.0, u_pArms2.y + 10.0, u_pArms2.y - 12.0)
                        * smoothstep(u_pArms2.z - 10.0, u_pArms2.z + 12.0, orig.y)
                        * invSmooth(u_pArms2.w + 10.0, u_pArms2.w - 12.0, orig.y);
            float wArmR = bandX(orig.x, u_pExtraA.x - 10.0, u_pExtraA.x + 12.0, u_pExtraA.y + 10.0, u_pExtraA.y - 12.0)
                        * smoothstep(u_pExtraA.z - 10.0, u_pExtraA.z + 12.0, orig.y)
                        * invSmooth(u_pExtraA.w + 10.0, u_pExtraA.w - 12.0, orig.y);
            if (wArmL > 0.001) {
              p = mix(p, rotate2d(p, u_pArms.xy, sin(u_time * 11.2) * 0.115 - wind * 0.03), wArmL);
            }
            if (wArmR > 0.001) {
              p = mix(p, rotate2d(p, u_pArms.zw, sin(u_time * 11.8 + 2.35) * 0.115 + wind * 0.03), wArmR);
            }

            // 2) Wind-billowing outer hair wings
            if (u_rigFlagsA.z > 0.5 && u_pHair.w > 0.01) {
              float hCx = u_pHair.x;
              float hIn = u_pHair.y;
              float hOut = u_pHair.z;
              float hTop = u_pNeck.x;
              float hBot = u_pNeck.y;
              float wWingL = invSmooth(hCx - hIn, hCx - hOut, orig.x)
                           * smoothstep(hTop, hTop + 34.0, orig.y)
                           * invSmooth(hBot + 24.0, hBot - 8.0, orig.y);
              float wWingR = safeSmooth(hCx + hIn, hCx + hOut, orig.x)
                           * smoothstep(hTop, hTop + 34.0, orig.y)
                           * invSmooth(hBot + 24.0, hBot - 8.0, orig.y);
              if (wWingL > 0.001) {
                float angWL = wind * 0.085 + sin(u_time * 7.6) * (0.042 + wind * 0.022);
                vec2 pWL = rotate2d(p, vec2(hCx - hIn, hTop + 20.0), angWL);
                pWL.y -= sin(u_time * 9.5 - max(0.0, (hCx - hIn) - orig.x) * 0.018) * 1.8;
                pWL.x -= drift * 0.9;
                p = mix(p, pWL, wWingL);
              }
              if (wWingR > 0.001) {
                float angWR = -wind * 0.085 + sin(u_time * 8.1 + 1.55) * (0.042 + wind * 0.022);
                vec2 pWR = rotate2d(p, vec2(hCx + hIn, hTop + 20.0), angWR);
                pWR.y -= sin(u_time * 9.5 - max(0.0, orig.x - (hCx + hIn)) * 0.018) * 1.8;
                pWR.x -= drift * 0.9;
                p = mix(p, pWR, wWingR);
              }
            }

            // 3) Skirt hem wind ripple
            if (u_rigFlagsA.w > 0.5 && u_pHair2.x > 0.01) {
              float skTop = u_pNeck.z;
              float skBot = u_pNeck.w;
              float bodyCx = u_pFace.z;
              float wSkirtFall = smoothstep(skTop, skTop + 32.0, orig.y)
                               * invSmooth(skBot + 20.0, skBot - 8.0, orig.y)
                               * bandX(orig.x, bodyCx - 96.0, bodyCx - 66.0, bodyCx + 96.0, bodyCx + 66.0);
              p.y -= wSkirtFall * (wind * 2.2 + sin(u_time * 13.0 + orig.x * 0.06) * 1.7);
            }

            // 4) Panicked kicking Left & Right legs
            float legTopY = u_pBody.x;
            float legPivY = u_pBody.y;
            float legSpan = max(24.0, fallAnchor.y - legTopY);
            float legY = smoothstep(legTopY - 2.0, legTopY + min(26.0, legSpan * 0.42), orig.y);
            float lMin = u_pLegsA.x;
            float lPiv = u_pLegsA.y;
            float lSplit = u_pLegsA.z;
            float rPiv = u_pLegsA.w;
            float rMax = u_pLegsB.x;
            float wLegL = legY * bandX(orig.x, lMin - 10.0, lMin + 4.0, lSplit + 5.0, lSplit - 5.0);
            float wLegR = legY * bandX(orig.x, lSplit - 5.0, lSplit + 5.0, rMax + 10.0, rMax - 4.0);
            float fallLegFreq = 10.6;
            if (wLegL > 0.001) p = mix(p, rotate2d(p, vec2(lPiv, legPivY), sin(u_time * fallLegFreq) * 0.105), wLegL);
            if (wLegR > 0.001) p = mix(p, rotate2d(p, vec2(rPiv, legPivY), sin(u_time * fallLegFreq + 2.75) * 0.105), wLegR);
          }

          p = pivot + (p - pivot) * u_dangleScale;
          p = rotate2d(p, pivot, u_dangleAngle);
          worldPos = u_anchor + (p - fallAnchor) * u_scale;
        } else {
        // === MID-AIR FREE-FALLING DROP MESH (upward wind billowing & kicking limbs) ===
        float wind = max(0.25, u_clothPull.x);
        float drift = u_clothPull.y;

        // 1) Panicked flailing Left & Right raised arms
        float wArmL = invSmooth(164.0, 140.0, orig.x) * smoothstep(66.0, 96.0, orig.x) * smoothstep(148.0, 170.0, orig.y) * invSmooth(236.0, 214.0, orig.y);
        float wArmR = smoothstep(336.0, 360.0, orig.x) * invSmooth(428.0, 400.0, orig.x) * smoothstep(134.0, 158.0, orig.y) * invSmooth(228.0, 206.0, orig.y);
        float armAmpF = 0.115;
        if (wArmL > 0.001) {
          p = mix(p, rotate2d(p, vec2(158.0, 224.0), sin(u_time * 11.2) * armAmpF - wind * 0.03), wArmL);
        }
        if (wArmR > 0.001) {
          p = mix(p, rotate2d(p, vec2(342.0, 222.0), sin(u_time * 11.8 + 2.35) * armAmpF + wind * 0.03), wArmR);
        }

        // 2) Wind-billowing hair wings / outer scarf ribbons (+ coat-tail separation for precision rig)
        float leftSep = orig.y - (180.0 - orig.x) * 0.65;
        float rightSep = orig.y - (orig.x - 310.0) * 0.55;
        float maskProt = 1.0 - gauss2d(orig, vec2(160.0, 102.0), vec2(58.0, 72.0));
        float wWingL = invSmooth(172.0, 120.0, orig.x)
                     * smoothstep(206.0, 240.0, orig.y)
                     * invSmooth(344.0, 316.0, orig.y) * maskProt;
        float wWingR = smoothstep(338.0, 386.0, orig.x)
                     * smoothstep(196.0, 232.0, orig.y)
                     * invSmooth(338.0, 310.0, orig.y);
        if (wWingL > 0.001) {
          float angWL = wind * 0.085 + sin(u_time * 7.6) * (0.042 + wind * 0.022);
          vec2 pWL = rotate2d(p, vec2(172.0, 220.0), angWL);
          pWL.y -= sin(u_time * 9.5 - (172.0 - orig.x) * 0.018) * 1.8;
          pWL.x -= drift * 0.9;
          p = mix(p, pWL, wWingL);
        }
        if (wWingR > 0.001) {
          float angWR = -wind * 0.085 + sin(u_time * 8.1 + 1.55) * (0.042 + wind * 0.022);
          vec2 pWR = rotate2d(p, vec2(338.0, 215.0), angWR);
          pWR.y -= sin(u_time * 9.5 - (orig.x - 338.0) * 0.018) * 1.8;
          pWR.x -= drift * 0.9;
          p = mix(p, pWR, wWingR);
        }

        float wCoatL = invSmooth(192.0, 158.0, orig.x) * smoothstep(314.0, 336.0, orig.y) * invSmooth(374.0, 348.0, leftSep);
        float wCoatR = smoothstep(308.0, 342.0, orig.x) * smoothstep(306.0, 330.0, orig.y) * invSmooth(374.0, 348.0, rightSep);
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

        // 3) Skirt hem wind ripple
        float wSkirtFall = smoothstep(312.0, 348.0, orig.y)
                         * invSmooth(392.0, 366.0, orig.y)
                         * bandX(orig.x, 156.0, 186.0, 344.0, 314.0);
        p.y -= wSkirtFall * (wind * 2.2 + sin(u_time * 13.0 + orig.x * 0.06) * 1.7);

        // 4) Panicked kicking Left & Right legs
        float wLegL = smoothstep(360.0, 386.0, orig.y)
                    * bandX(orig.x, 158.0, 178.0, 252.0, 236.0)
                    * smoothstep(352.0, 378.0, leftSep);
        float wLegR = smoothstep(358.0, 384.0, orig.y)
                    * bandX(orig.x, 256.0, 272.0, 362.0, 342.0)
                    * smoothstep(352.0, 378.0, rightSep);
        float fallLegFreq = 10.6;
        if (wLegL > 0.001) p = mix(p, rotate2d(p, vec2(218.0, 366.0), sin(u_time * fallLegFreq) * 0.105), wLegL);
        if (wLegR > 0.001) p = mix(p, rotate2d(p, vec2(290.0, 364.0), sin(u_time * fallLegFreq + 2.75) * 0.105), wLegR);

        vec2 pivot = vec2(242.0, 222.0);
        p = pivot + (p - pivot) * u_dangleScale;
        p = rotate2d(p, pivot, u_dangleAngle);
        worldPos = u_anchor + (p - vec2(256.0, 485.0)) * u_scale;
        }

      } else {
        // === STANDING (mode=0) & SITTING (mode=2) ===
        bool isSit = (u_mode == 2);
        vec2 anchorPx = (u_standAnchor.y > 10.0) ? u_standAnchor : (isSit ? vec2(256.0, 486.0) : vec2(256.0, 490.0));

        if (!isMask && !isParam) {
          // === UNIVERSAL SINGLE-IMAGE / CALIBRATED FLAT-SPRITE RIG ===
          // Zero positional body-part slicing, zero head-compression parallax, zero rubber/jelly waves!
          // 1) Optional calibrated soft-body cheek pinch (strictly relative to user-pinned cheek origin)
          if (u_rigType == 2 && dot(u_cheekPull, u_cheekPull) > 0.0001) {
            float wCheek = gauss2d(orig, u_cheekOrigin, vec2(38.0, 32.0))
                         * invSmooth(u_cheekOrigin.y + 58.0, u_cheekOrigin.y + 20.0, orig.y)
                         * smoothstep(u_cheekOrigin.y - 58.0, u_cheekOrigin.y - 24.0, orig.y);
            p += u_cheekPull * wCheek;
          }

          // 2) Clean whole-body affine breathing, squash-stretch & optional rigid micro-sway around ground/seat pivot (strictly zero face/limb slicing!)
          vec2 pivotPx = isSit
            ? vec2(anchorPx.x, (u_sitSeatY > 100.0 ? u_sitSeatY : 364.0))
            : anchorPx;
          p.x = pivotPx.x + (p.x - pivotPx.x) * u_bodyScaleX;
          p.y = pivotPx.y + (p.y - pivotPx.y) * u_bodyScaleY;

          if (abs(u_airTilt) > 0.0001) {
            p = rotate2d(p, pivotPx, u_airTilt);
          }

          worldPos = u_anchor + (p - anchorPx) * u_scale;
        } else if (isParam) {
          // === PARAMETRIC ADJUSTABLE LIVE2D DEFORMER (u_rigType == 3, proportion-independent) ===
          // 1) Soft-body Mochi Cheek Pinch deformation (strictly relative to calibrated cheek origin)
          if (dot(u_cheekPull, u_cheekPull) > 0.0001) {
            float wCheek = gauss2d(orig, u_cheekOrigin, vec2(40.0, 34.0))
                         * invSmooth(u_cheekOrigin.y + 58.0, u_cheekOrigin.y + 20.0, orig.y)
                         * smoothstep(u_cheekOrigin.y - 58.0, u_cheekOrigin.y - 24.0, orig.y);
            p += u_cheekPull * wCheek;
          }

          // 2) Smooth 3D spherical Live2D head-turn parallax
          vec2 faceC = u_pFace.xy;
          vec2 faceR = max(vec2(24.0, 20.0), u_pFace.zw);
          float neckY = u_pNeck.y;
          float neckBand = max(10.0, u_pNeck.z);
          if (u_rigFlagsA.x > 0.5) {
            float wFace = gauss2d(orig, faceC, faceR);
            float wCrown = gauss2d(orig, vec2(faceC.x, faceC.y - faceR.y * 0.65), vec2(faceR.x * 1.65, faceR.y * 1.95))
                         * invSmooth(neckY + neckBand, neckY - neckBand * 1.4, orig.y);
            float wBack = safeSmooth(faceR.x * 0.75, faceR.x * 1.55, abs(orig.x - faceC.x))
                        * invSmooth(neckY + neckBand * 1.1, faceC.y - faceR.y * 0.8, orig.y);
            p.x += (wFace * 7.6 + wCrown * 1.3 - wBack * 2.4) * u_lookX;
            p.y += (wFace * 2.9 + wCrown * 1.0) * u_lookY;
          }

          // 3) Flowing outer hair wings breeze + 2D follow-through
          float wingCx = u_pHair.x;
          float wingH = safeSmooth(u_pHair.y, u_pHair.z, abs(orig.x - wingCx));
          float wingSign = sign(orig.x - wingCx);
          float hairTopY = u_pHair.w;
          float hairEndY = u_pHair2.x;
          float hairAmp = u_pHair2.y;
          if (u_rigFlagsA.z > 0.5 && hairAmp > 0.01) {
            float wHairTip = wingH
                           * safeSmooth(hairTopY, max(hairTopY + 24.0, hairEndY - 22.0), orig.y)
                           * invSmooth(hairEndY + 42.0, hairEndY, orig.y);
            float ampRatio = hairAmp / 4.0;
            float hairWave = sin(u_time * 2.15 - (orig.y - hairTopY) * 0.017) * hairAmp
                           + sin(u_time * 3.7 - (orig.y - hairTopY) * 0.028) * (hairAmp * 0.275);
            p.x += wHairTip * (u_hairVec.x * 1.1 * ampRatio + hairWave - u_lookX * 2.2 * ampRatio
                             + wingSign * max(0.0, -u_hairVec.y) * 0.42 * ampRatio);
            p.y += wHairTip * clamp(u_hairVec.y * ampRatio, -18.0, 10.0);
          }

          // 4) Smooth C2 continuous head tilt & bounce around calibrated neck pivot
          if (u_rigFlagsA.y > 0.5) {
            float neckTrans = invSmooth(neckY + neckBand, neckY - neckBand, orig.y);
            float hairTrans = invSmooth(hairEndY, hairTopY, orig.y);
            float wHead = mix(neckTrans, hairTrans, wingH);
            p = rotate2d(p, u_pNeck.xy, u_headTilt * wHead);
            p.y += u_headBounceY * wHead;
          }

          float bodyCx = u_pBody.x;
          float chestY = u_pNeck.w;
          float skTop = u_pHair2.z;
          float skBot = u_pHair2.w;
          float skAmp = u_pBody.y;

          if (isSit) {
            float seatY = u_pBody.z;
            float aboveSeat = invSmooth(seatY, max(40.0, seatY - 135.0), orig.y);
            float chestM = gauss2d(orig, vec2(bodyCx, chestY), vec2(84.0, 60.0));
            float sxUpper = 1.0 + (u_bodyScaleX - 1.0) * aboveSeat + u_breath * 0.012 * chestM;
            p.x = bodyCx + (p.x - bodyCx) * sxUpper;
            p.y = seatY - (seatY - p.y) * mix(1.0, u_bodyScaleY, aboveSeat);
            p.x += u_bodyLean * aboveSeat * 92.0;

            if (u_rigFlagsA.w > 0.5 && skAmp > 0.01) {
              float wCoatSide = safeSmooth(skTop, skBot, orig.y)
                              * invSmooth(skBot + 32.0, skBot, orig.y)
                              * smoothstep(48.0, 82.0, abs(orig.x - bodyCx));
              float sitCoatSign = sign(orig.x - bodyCx);
              p.x += wCoatSide * (sin(u_time * 2.2 - orig.y * 0.022) * skAmp
                                + u_coatVec.x * 0.62 + sitCoatSign * max(0.0, -u_coatVec.y) * 0.45);
              p.y += wCoatSide * clamp(u_coatVec.y * 0.65, -12.0, 7.0);
            }

            if (u_rigFlagsB.x > 0.5) {
              float kneeY = u_pBody.w;
              float legSpan = max(28.0, anchorPx.y - kneeY);
              float belowKnee = smoothstep(kneeY - 2.0, kneeY + min(28.0, legSpan * 0.38), orig.y);
              float lMin = u_pLegsA.x;
              float lPiv = u_pLegsA.y;
              float lSplit = u_pLegsA.z;
              float rPiv = u_pLegsA.w;
              float rMax = u_pLegsB.x;
              float wLegL = belowKnee * bandX(orig.x, lMin - 10.0, lMin + 4.0, lSplit + 5.0, lSplit - 5.0);
              float wLegR = belowKnee * bandX(orig.x, lSplit - 5.0, lSplit + 5.0, rMax + 10.0, rMax - 4.0);
              float angL = sin(u_legPhase) * u_legAmp;
              float angR = sin(u_legPhase + 2.95) * u_legAmp;
              float fwdL = 0.5 + 0.5 * cos(u_legPhase);
              float fwdR = 0.5 + 0.5 * cos(u_legPhase + 2.95);
              float downRatio = clamp((orig.y - kneeY) / max(36.0, legSpan), 0.0, 1.0);
              float fwdLift = 5.0 * (u_legAmp / 0.115) * clamp(legSpan / 95.0, 0.55, 1.15);
              if (wLegL > 0.001) {
                vec2 pL = rotate2d(p, vec2(lPiv, kneeY), angL);
                pL.y -= fwdL * downRatio * fwdLift;
                p = mix(p, pL, wLegL);
              }
              if (wLegR > 0.001) {
                vec2 pR = rotate2d(p, vec2(rPiv, kneeY), angR);
                pR.y -= fwdR * downRatio * fwdLift;
                p = mix(p, pR, wLegR);
              }
            }
          } else {
            if (u_rigFlagsA.w > 0.5 && skAmp > 0.01) {
              float wSkirt = safeSmooth(skTop, skBot, orig.y) * invSmooth(skBot + 36.0, skBot, orig.y) * (1.0 - wingH * 0.7);
              p.x += wSkirt * sin(u_time * 2.0 - orig.y * 0.02) * skAmp;

              float wCoatTail = safeSmooth(skTop + 16.0, skBot + 8.0, orig.y)
                              * invSmooth(min(anchorPx.y - 6.0, skBot + 42.0), skBot + 14.0, orig.y)
                              * smoothstep(42.0, 74.0, abs(orig.x - bodyCx));
              float coatSign = sign(orig.x - bodyCx);
              p.x += wCoatTail * (sin(u_time * 2.35 - orig.y * 0.024) * (skAmp * 1.25) + u_coatVec.x * 0.80
                                + coatSign * (u_breath * 1.3 + max(0.0, -u_coatVec.y) * 0.6));
              p.y += wCoatTail * clamp(u_coatVec.y * 0.75, -14.0, 8.0);
            }

            float chestM = gauss2d(orig, vec2(anchorPx.x, chestY), vec2(86.0, 66.0));
            float upFromFeet = invSmooth(anchorPx.y, max(40.0, anchorPx.y - 140.0), orig.y);
            float sx = 1.0 + (u_bodyScaleX - 1.0) * upFromFeet + u_breath * 0.011 * chestM;
            p.x = anchorPx.x + (p.x - anchorPx.x) * sx;
            p.y = anchorPx.y - (anchorPx.y - p.y) * u_bodyScaleY;
            p.x += u_bodyLean * invSmooth(anchorPx.y - 38.0, max(40.0, neckY - 24.0), orig.y) * 110.0;

            if (abs(u_airTilt) > 0.0001) {
              p = rotate2d(p, anchorPx, u_airTilt);
            }
          }

          worldPos = u_anchor + (p - anchorPx) * u_scale;
        } else {
        // === PRECISION MASK-GIRL CONTINUOUS LIVE2D DEFORMER ===
        // 1) Soft-body Mochi Cheek Pinch deformation
        if (dot(u_cheekPull, u_cheekPull) > 0.0001) {
          float wCheek = gauss2d(orig, u_cheekOrigin, vec2(40.0, 34.0))
                       * invSmooth(262.0, 224.0, orig.y)
                       * smoothstep(144.0, 174.0, orig.y);
          p += u_cheekPull * wCheek;
        }

        // 2) Smooth 3D spherical Live2D head-turn parallax
        vec2 faceC = isSit ? vec2(240.0, 187.0) : vec2(241.0, 184.0);
        float wFace = gauss2d(orig, faceC, vec2(74.0, 52.0));
        float wMask = gauss2d(orig, vec2(166.0, 100.0), vec2(56.0, 66.0));
        float wCrown = gauss2d(orig, vec2(248.0, 148.0), vec2(126.0, 106.0))
                     * invSmooth(264.0, 198.0, orig.y);
        float wBack = smoothstep(56.0, 118.0, abs(orig.x - 246.0))
                    * invSmooth(268.0, 138.0, orig.y) * (1.0 - wMask * 0.85);
        float faceGainX = u_lookX > 0.0 ? 8.4 : 7.0;
        p.x += (wFace * faceGainX + wMask * 0.85 + wCrown * 1.4 - wBack * 2.6) * u_lookX;
        p.y += (wFace * 3.0 + wMask * 1.2 + wCrown * 1.0) * u_lookY;

        // 3) Flowing outer hair locks & trailing scarf ribbons silk breeze + 2D follow-through
        float wingCx = 254.0;
        float wingH = smoothstep(70.0, 106.0, abs(orig.x - wingCx));
        float wingSign = sign(orig.x - wingCx);
        float hairEndY = isSit ? 380.0 : 418.0;
        float wHairTip = wingH * smoothstep(172.0, hairEndY - 22.0, orig.y) * invSmooth(hairEndY + 46.0, hairEndY, orig.y);
        float hairWave = sin(u_time * 2.15 - (orig.y - 172.0) * 0.017) * 4.0
                       + sin(u_time * 3.7 - (orig.y - 172.0) * 0.028) * 1.1;
        p.x += wHairTip * (u_hairVec.x * 1.15 + hairWave - u_lookX * 2.4 + wingSign * max(0.0, -u_hairVec.y) * 0.45);
        p.y += wHairTip * clamp(u_hairVec.y, -18.0, 10.0);

        // 4) Smooth C2 continuous head tilt & bounce around neck pivot
        float neckTrans = invSmooth(258.0, 210.0, orig.y);
        float hairTrans = invSmooth(isSit ? 355.0 : 385.0, 172.0, orig.y);
        float wHead = mix(neckTrans, hairTrans, smoothstep(68.0, 108.0, abs(orig.x - 254.0)));
        vec2 neckPivot = isSit ? vec2(246.0, 240.0) : vec2(250.0, 238.0);
        p = rotate2d(p, neckPivot, u_headTilt * wHead);
        p.y += u_headBounceY * wHead;

        if (isSit) {
          // === SITTING MODE: BREATHE STRICTLY ABOVE SEAT + ALTERNATING KNEE-PIVOT LEG SWING ===
          float seatY = 374.0;
          float aboveSeat = invSmooth(374.0, 235.0, orig.y);
          float bodyCx = 250.0;
          float chestM = gauss2d(orig, vec2(bodyCx, 294.0), vec2(86.0, 64.0));
          float sxUpper = 1.0 + (u_bodyScaleX - 1.0) * aboveSeat + u_breath * 0.012 * chestM;
          p.x = bodyCx + (p.x - bodyCx) * sxUpper;
          p.y = seatY - (seatY - p.y) * mix(1.0, u_bodyScaleY, aboveSeat);
          p.x += u_bodyLean * aboveSeat * 95.0;

          // Outer coat-tails / hip ribbons fluttering softly
          float coatCx = 252.0;
          float wCoatSide = smoothstep(326.0, 392.0, orig.y)
                          * invSmooth(452.0, 418.0, orig.y)
                          * smoothstep(52.0, 82.0, abs(orig.x - coatCx));
          float sitCoatSign = sign(orig.x - coatCx);
          p.x += wCoatSide * (sin(u_time * 2.2 - orig.y * 0.022) * 2.6
                            + u_coatVec.x * 0.65 + sitCoatSign * max(0.0, -u_coatVec.y) * 0.52);
          p.y += wCoatSide * clamp(u_coatVec.y * 0.72, -14.0, 8.0);

          // Independent Left & Right hanging legs swinging alternately around their knees
          float belowKnee = smoothstep(374.0, 408.0, orig.y);
          float wLegL = belowKnee * bandX(orig.x, 186.0, 198.0, 256.0, 246.0);
          float wLegR = belowKnee * bandX(orig.x, 248.0, 258.0, 322.0, 310.0);
          float angL = sin(u_legPhase) * u_legAmp;
          float angR = sin(u_legPhase + 2.95) * u_legAmp;
          float fwdL = 0.5 + 0.5 * cos(u_legPhase);
          float fwdR = 0.5 + 0.5 * cos(u_legPhase + 2.95);
          float downRatio = clamp((orig.y - 376.0) / 110.0, 0.0, 1.0);
          float kneeY = 376.0;
          if (wLegL > 0.001) {
            vec2 pL = rotate2d(p, vec2(222.0, kneeY), angL);
            pL.y -= fwdL * downRatio * (5.5 * (u_legAmp / 0.115));
            p = mix(p, pL, wLegL);
          }
          if (wLegR > 0.001) {
            vec2 pR = rotate2d(p, vec2(282.0, kneeY), angR);
            pR.y -= fwdR * downRatio * (5.5 * (u_legAmp / 0.115));
            p = mix(p, pR, wLegR);
          }
        } else {
          // === STANDING MODE: FEET LOCKED AT anchorPx + SKIRT & COAT-TAIL FLUTTER + BREATHING ===
          float wSkirt = smoothstep(300.0, 385.0, orig.y) * invSmooth(468.0, 430.0, orig.y) * (1.0 - wingH * 0.7);
          p.x += wSkirt * sin(u_time * 2.0 - orig.y * 0.02) * 2.1;

          float wCoatTail = smoothstep(336.0, 430.0, orig.y)
                          * invSmooth(482.0, 452.0, orig.y)
                          * smoothstep(44.0, 74.0, abs(orig.x - 256.0));
          float coatSign = sign(orig.x - 256.0);
          p.x += wCoatTail * (sin(u_time * 2.35 - orig.y * 0.024) * 3.0 + u_coatVec.x * 0.85
                            + coatSign * (u_breath * 1.4 + max(0.0, -u_coatVec.y) * 0.65));
          p.y += wCoatTail * clamp(u_coatVec.y * 0.82, -16.0, 8.0);

          float chestM = gauss2d(orig, vec2(anchorPx.x, 290.0), vec2(88.0, 68.0));
          float upFromFeet = invSmooth(anchorPx.y, anchorPx.y - 140.0, orig.y);
          float sx = 1.0 + (u_bodyScaleX - 1.0) * upFromFeet + u_breath * 0.011 * chestM;
          p.x = anchorPx.x + (p.x - anchorPx.x) * sx;
          p.y = anchorPx.y - (anchorPx.y - p.y) * u_bodyScaleY;
          p.x += u_bodyLean * invSmooth(450.0, 215.0, orig.y) * 115.0;

          if (abs(u_airTilt) > 0.0001) {
            p = rotate2d(p, anchorPx, u_airTilt);
          }
        }

        worldPos = u_anchor + (p - anchorPx) * u_scale;
        }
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

    // Parametric rig fragment uniforms (used strictly when u_rigType == 3)
    uniform vec4 u_rigFlagsC;
    uniform vec4 u_pDizzy;      // dizzyLeftX, dizzyLeftY, dizzyRightX, dizzyRightY
    uniform vec4 u_pDizzy2;     // dizzyRadius, mouthX, mouthY, 0
    uniform vec4 u_pCheekPair;  // cheekLeftX, cheekLeftY, cheekRightX, cheekRightY

    float invSmooth(float hi, float lo, float x) {
      return 1.0 - smoothstep(lo, max(lo + 0.001, hi), x);
    }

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
      bool isParam = (u_rigType == 3);

      // === AIRBORNE / LIFTED MODES (4 = high-lift, 5 = falling, 1 = low-lift) ===
      if (u_mode == 4 || u_mode == 5 || u_mode == 1) {
        if (!isMask && !isParam) {
          outColor = texture(u_texBase, v_uv);
          return;
        }
        vec2 px = v_uv * 512.0;

        if (isParam) {
          if (u_mode == 4) {
            if (u_layerMode == 2 || u_layerMode == 3 || u_layerMode == 5 || u_layerMode == 6) {
              outColor = texture(u_texBase, v_uv);
              return;
            }
            vec2 basePx = px;
            bool hasDizzy = (u_rigFlagsC.w > 0.5 && u_pDizzy2.x > 4.0);
            if (hasDizzy && u_pDizzy2.y > 10.0 && u_pDizzy2.z > 10.0) {
              vec2 dm = (px - u_pDizzy2.yz) / vec2(18.0, 10.0);
              float wMouthH = exp(-dot(dm, dm));
              if (wMouthH > 0.01) {
                basePx.y += sin(u_time * 14.5 + px.x * 0.25) * (0.75 + u_patBlush * 1.0) * wMouthH;
              }
            }
            vec4 col = texture(u_texBase, basePx / 512.0);
            if (hasDizzy) {
              vec2 spL = u_pDizzy.xy;
              vec2 spR = u_pDizzy.zw;
              vec2 rad = vec2(u_pDizzy2.x, u_pDizzy2.x * 1.04);
              float dL = length((px - spL) / rad);
              float dR = length((px - spR) / rad);
              if (dL < 1.05) {
                col = mix(col, texture(u_texBase, rotEllip(px, spL, rad, u_dizzySpin) / 512.0), invSmooth(1.04, 0.90, dL));
              } else if (dR < 1.05) {
                col = mix(col, texture(u_texBase, rotEllip(px, spR, rad, u_dizzySpin * 1.06) / 512.0), invSmooth(1.04, 0.90, dR));
              }
              if (u_patBlush > 0.02) {
                vec2 dBL = (px - (spL + vec2(0.0, rad.y * 1.15))) / vec2(24.0, 15.0);
                vec2 dBR = (px - (spR + vec2(0.0, rad.y * 1.15))) / vec2(24.0, 15.0);
                col = applySkinBlush(col, (exp(-dot(dBL, dBL)) + exp(-dot(dBR, dBR))) * u_patBlush * 0.18, vec3(1.0, 0.44, 0.54), 0.26);
              }
            }
            outColor = col;
            return;
          }
          if (u_mode == 1) {
            if (u_layerMode == 2 || u_layerMode == 3) {
              outColor = texture(u_texBase, v_uv);
              return;
            }
            vec4 col = texture(u_texBase, v_uv);
            if (u_patBlush > 0.02 && u_pCheekPair.y > 10.0) {
              vec2 dBL = (px - u_pCheekPair.xy) / vec2(26.0, 16.0);
              vec2 dBR = (px - u_pCheekPair.zw) / vec2(26.0, 16.0);
              col = applySkinBlush(col, (exp(-dot(dBL, dBL)) + exp(-dot(dBR, dBR))) * u_patBlush * 0.15, vec3(1.0, 0.45, 0.55), 0.22);
            }
            outColor = col;
            return;
          }
          outColor = texture(u_texBase, v_uv);
          return;
        }

        if (u_mode == 4) {
          if (u_layerMode == 2 || u_layerMode == 3 || u_layerMode == 5 || u_layerMode == 6) {
            outColor = texture(u_texBase, v_uv);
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
            col = mix(col, texture(u_texBase, rotEllip(px, spL, radL, u_dizzySpin) / 512.0), invSmooth(1.04, 0.90, dL));
          } else if (dR < 1.05) {
            col = mix(col, texture(u_texBase, rotEllip(px, spR, radR, u_dizzySpin * 1.06) / 512.0), invSmooth(1.04, 0.90, dR));
          }

          if (u_patBlush > 0.02) {
            vec2 dBL = (px - vec2(166.0, 240.0)) / vec2(24.0, 15.0);
            vec2 dBR = (px - vec2(242.0, 224.0)) / vec2(24.0, 15.0);
            col = applySkinBlush(col, (exp(-dot(dBL, dBL)) + exp(-dot(dBR, dBR))) * u_patBlush * 0.18, vec3(1.0, 0.44, 0.54), 0.26);
          }
          outColor = col;
          return;
        }

        if (u_mode == 5) {
          // Precision Free-Fall: panicked quivering eyes glancing downward
          vec2 eyeL = vec2(199.3, 179.1), eyeR = vec2(272.0, 174.8);
          vec2 dL = (px - eyeL) / vec2(17.5, 19.0), dR = (px - eyeR) / vec2(17.5, 19.0);
          float wL = exp(-dot(dL, dL)) * smoothstep(eyeL.y - 20.0, eyeL.y - 11.5, px.y) * invSmooth(eyeL.y + 21.0, eyeL.y + 14.0, px.y);
          float wR = exp(-dot(dR, dR)) * smoothstep(eyeR.y - 19.5, eyeR.y - 11.0, px.y) * invSmooth(eyeR.y + 21.0, eyeR.y + 14.0, px.y);
          vec2 panicGaze = vec2(sin(u_time * 16.0) * 1.2 + sin(u_time * 6.8) * 1.0, 2.0 + cos(u_time * 14.0) * 0.8);
          outColor = texture(u_texBase, (px - panicGaze * clamp(wL + wR, 0.0, 1.0)) / 512.0);
          return;
        }

        // Precision Low-Lift (u_mode == 1): >_< eye squeeze-quiver + chattering mouth + flustered blush
        if (u_layerMode == 2 || u_layerMode == 3) {
          outColor = texture(u_texBase, v_uv);
          return;
        }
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
        outColor = col;
        return;
      }

      // === STANDING (mode=0) & SITTING (mode=2): UNIFIED GAZE ROLL + BLINK + HAPPY + BLUSH ===
      vec2 baseUv = v_uv;
      if (u_blink < 0.99 && (isMask || ((u_rigType == 2 || isParam) && u_eyeRad > 4.0))) {
        vec2 px = v_uv * 512.0;
        if (isMask) {
          bool isSit = (u_mode == 2);
          vec2 eyeL = isSit ? vec2(203.8, 186.8) : vec2(204.5, 183.5);
          vec2 eyeR = isSit ? vec2(276.0, 183.0) : vec2(277.5, 179.5);
          vec2 dL = (px - eyeL) / vec2(19.5, 22.0);
          vec2 dR = (px - eyeR) / vec2(19.5, 22.0);
          float wL = exp(-dot(dL, dL)) * smoothstep(eyeL.y - 22.5, eyeL.y - 13.5, px.y) * invSmooth(eyeL.y + 25.0, eyeL.y + 17.5, px.y);
          float wR = exp(-dot(dR, dR)) * smoothstep(eyeR.y - 21.5, eyeR.y - 12.5, px.y) * invSmooth(eyeR.y + 25.0, eyeR.y + 17.5, px.y);
          float eyeW = clamp(wL + wR, 0.0, 1.0) * (1.0 - u_blink);
          float gazeXL = u_lookX > 0.0 ? u_lookX * 4.6 : u_lookX * 4.0;
          float gazeXR = u_lookX > 0.0 ? u_lookX * 5.4 : u_lookX * 4.0;
          float gazeY = clamp(u_lookY, -0.85, 0.72) * 2.5;
          vec2 samplePx = px - vec2((gazeXL * wL + gazeXR * wR) * (1.0 - u_blink), gazeY * eyeW);
          if (u_happy > 0.05) {
            float twL = invSmooth(13.5, 8.0, length(samplePx - eyeL)) * u_happy;
            float twR = invSmooth(13.5, 8.0, length(samplePx - eyeR)) * u_happy;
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
            col = mix(colBase, colBlink, invSmooth(wipeY + 0.022, wipeY - 0.022, v_uv.y));
          }
        } else if (isParam && u_eyeRad > 4.0) {
          if (u_blink >= 0.999) {
            col = colBlink;
          } else {
            float eyeMidY = (u_eyeL.y + u_eyeR.y) * 0.5 / 512.0;
            float halfSpan = clamp((u_eyeRad * 1.9) / 512.0, 0.045, 0.095);
            float wipeY = mix(eyeMidY - halfSpan, eyeMidY + halfSpan, u_blink);
            col = mix(colBase, colBlink, invSmooth(wipeY + 0.020, wipeY - 0.020, v_uv.y));
          }
        } else {
          col = mix(col, colBlink, smoothstep(0.15, 0.85, u_blink));
        }
      }

      if (u_happy > 0.001) {
        col = mix(col, texture(u_texHappy, isParam ? v_uv : baseUv), u_happy);
      }

      if ((isMask || u_rigType == 2 || isParam) && (u_cheekBlush > 0.005 || u_patBlush > 0.005)) {
        vec2 px = v_uv * 512.0;
        float blushW = 0.0;
        if (u_cheekBlush > 0.005) {
          vec2 d = (px - u_cheekOrigin) / (isMask ? vec2(32.0, 24.0) : vec2(30.0, 22.0));
          blushW += exp(-dot(d, d)) * u_cheekBlush * 0.24;
        }
        if (u_patBlush > 0.005 && (isMask || u_eyeRad > 4.0 || (isParam && u_pCheekPair.y > 10.0))) {
          vec2 cL = isMask
            ? vec2(195.0, (u_mode == 2) ? 210.0 : 206.0)
            : (isParam && u_pCheekPair.y > 10.0)
              ? u_pCheekPair.xy
              : vec2(u_eyeL.x - 6.0, u_eyeL.y + 28.0);
          vec2 cR = isMask
            ? vec2(289.0, (u_mode == 2) ? 210.0 : 206.0)
            : (isParam && u_pCheekPair.w > 10.0)
              ? u_pCheekPair.zw
              : vec2(u_eyeR.x + 6.0, u_eyeR.y + 28.0);
          vec2 bRad = vec2(26.0, isMask ? 17.0 : 16.0);
          vec2 dBL = (px - cL) / bRad;
          vec2 dBR = (px - cR) / bRad;
          blushW += (exp(-dot(dBL, dBL)) + exp(-dot(dBR, dBR))) * u_patBlush * (isMask ? 0.21 : 0.20);
        }
        col = applySkinBlush(col, blushW, vec3(1.0, 0.48, 0.56), isMask ? 0.36 : 0.30);
      }

      outColor = col;
    }
  `;

  function createProgramForGl(gl) {
    function compile(type, src) {
      const sh = gl.createShader(type);
      if (!sh) {
        throw new Error('Shader creation failed (null handle)');
      }
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
        const info = gl.getShaderInfoLog(sh) || 'unknown';
        gl.deleteShader(sh);
        throw new Error(`Shader compile error: ${info}`);
      }
      return sh;
    }
    let vs = null;
    let fs = null;
    let prog = null;
    try {
      vs = compile(gl.VERTEX_SHADER, VERT_SRC);
      fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
      prog = gl.createProgram();
      if (!prog) {
        throw new Error('Program creation failed (null handle)');
      }
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        const info = gl.getProgramInfoLog(prog) || 'unknown';
        gl.deleteProgram(prog);
        prog = null;
        throw new Error(`Program link error: ${info}`);
      }
      gl.detachShader(prog, vs);
      gl.detachShader(prog, fs);
      return prog;
    } finally {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
    }
  }

  const api = { VERT_SRC, FRAG_SRC, createProgram: createProgramForGl };
  root.ChibiShaders = api;
  if (typeof module === 'object' && module && module.exports) {
    module.exports = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
