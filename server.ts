import express from "express";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI, Modality } from "@google/genai";
import { rateLimit } from "./server/rateLimit";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Every /api route calls the paid Gemini image model.
  app.use("/api", rateLimit({
    perIp: 30,
    perDay: 60,
    reject: (res) => res.json({ error: "Usage limit reached. Please try again later." }),
  }));
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

  const getBase64Data = (dataUrl: string): string => {
    if (!dataUrl) return "";
    return dataUrl.split(',')[1] || dataUrl;
  };

  const getMimeType = (dataUrl: string): string => {
    const match = dataUrl.match(/^data:([^;]+);/);
    return match ? match[1] : 'image/png';
  };

  app.post("/api/generate-mockup", async (req, res) => {
    try {
      const { product, layers = [], instruction = "", productStyle } = req.body;
      if (!product?.data) {
        return res.status(400).json({ error: "Product image is required" });
      }
      if (!Array.isArray(layers) || layers.length === 0) {
        return res.status(400).json({ error: "At least one logo or text layer is required" });
      }

      const model = 'gemini-3-pro-image-preview';

      const parts: any[] = [{
        inlineData: {
          mimeType: product.mimeType || getMimeType(product.data),
          data: getBase64Data(product.data),
        },
      }];

      let layoutHints = "";
      let imageLayerCount = 0;
      let textLayerCount = 0;

      layers.forEach((layer: any, index: number) => {
        const p = layer.placement || {};
        const vPos = p.y < 33 ? "top" : p.y > 66 ? "bottom" : "center";
        const hPos = p.x < 33 ? "left" : p.x > 66 ? "right" : "center";
        const scaleX = p.scaleX ?? p.scale ?? 1;
        const scaleY = p.scaleY ?? p.scale ?? 1;
        const scaleDesc = scaleX === scaleY
          ? `${Number(scaleX).toFixed(2)}`
          : `${Number(scaleX).toFixed(2)}x width, ${Number(scaleY).toFixed(2)}x height (aspect unlocked)`;
        const rotation = Math.round(p.rotation ?? 0);
        const opacity = Math.round((p.opacity ?? 1) * 100);
        const blendMode = p.blendMode || 'normal';

        if (p.type === 'text') {
          textLayerCount += 1;
          const styleExtras: string[] = [];
          if (p.strokeWidth && p.strokeWidth > 0) {
            styleExtras.push(`stroke ${p.strokeWidth}px ${p.strokeColor || '#000000'}`);
          }
          if (p.shadowColor) {
            styleExtras.push(`shadow (${p.shadowOffsetX || 0}px, ${p.shadowOffsetY || 0}px, blur ${p.shadowBlur || 0}px, ${p.shadowColor})`);
          }
          if (p.textBgColor) {
            styleExtras.push(`background box ${p.textBgColor} (padding ${p.textBgPadding ?? 0}px, radius ${p.textBgRadius ?? 0}px)`);
          }
          if (p.curve) {
            styleExtras.push(`slant/curve ${p.curve}`);
          }
          const extrasStr = styleExtras.length > 0 ? `, Effects: ${styleExtras.join('; ')}` : '';
          layoutHints += `\n- Layer ${index + 1} (Text Layer ${textLayerCount}): Render text "${p.text || ''}" in font ${p.fontFamily || 'Inter'}, color ${p.fill || '#ffffff'}, align ${p.textAlign || 'center'}${extrasStr}. Place at ${vPos}-${hPos} area (approx coords: ${Math.round(p.x)}% x, ${Math.round(p.y)}% y). Scale: ${scaleDesc}. Rotation: ${rotation}°. Opacity: ${opacity}%. Blend Mode: ${blendMode}.`;
        } else if (layer.asset?.data) {
          imageLayerCount += 1;
          parts.push({
            inlineData: {
              mimeType: layer.asset.mimeType || getMimeType(layer.asset.data),
              data: getBase64Data(layer.asset.data),
            },
          });
          const imageRef = imageLayerCount + 1;
          layoutHints += `\n- Layer ${index + 1} (Logo Image ${imageRef}): Place at ${vPos}-${hPos} area (approx coords: ${Math.round(p.x)}% x, ${Math.round(p.y)}% y). Scale: ${scaleDesc}. Rotation: ${rotation}°. Opacity: ${opacity}%. Blend Mode: ${blendMode}.`;
        }
      });

      if (imageLayerCount === 0 && textLayerCount === 0) {
        return res.status(400).json({ error: "No valid image or text layers provided" });
      }

      let productFinishHint = "";
      if (productStyle?.gradientEnabled) {
        const gType = productStyle.gradientType === 'radial' ? 'radial' : 'linear';
        const c1 = productStyle.gradientColor1 || '#ffffff';
        const c2 = productStyle.gradientColor2 || '#e0e0e0';
        const angleInfo = gType === 'linear' ? ` at ${productStyle.gradientAngle ?? 45}°` : '';
        productFinishHint = `\nProduct Surface Finish / Gradient: Apply a ${gType} gradient across the base product from ${c1} to ${c2}${angleInfo}, preserving natural fabric/material texture, folds, lighting, and shadows.`;
      } else if (productStyle?.color && productStyle.color.toLowerCase() !== '#ffffff') {
        productFinishHint = `\nProduct Base Color: Tint the base product to ${productStyle.color} while preserving natural material texture, seams, and shading.`;
      }

      const taskTarget =
        imageLayerCount > 0 && textLayerCount > 0
          ? `Composite the provided logo images (images 2-${imageLayerCount + 1}) and render the specified text layers onto the first image (the product)`
          : imageLayerCount > 0
            ? `Composite the provided logo images (images 2-${imageLayerCount + 1}) onto the first image (the product)`
            : `Render the specified text layers onto the first image (the product)`;

      const finalPrompt = `
      User Instructions: ${instruction}
      ${productFinishHint}

      Layout Guidance based on user's rough placement on canvas:
      ${layoutHints}

      System Task: ${taskTarget} to create a realistic product mockup.
      Follow the Layout Guidance for positioning, scale, rotation angle, opacity, and blend mode interaction with the product surface, while prioritizing realistic surface warping, lighting, and perspective blending.
      Output ONLY the resulting image.
      `;

      parts.push({ text: finalPrompt });

      const response = await ai.models.generateContent({
        model,
        contents: { parts },
        config: { responseModalities: [Modality.IMAGE] },
      });

      const candidates = response.candidates;
      if (candidates && candidates[0]?.content?.parts) {
        for (const part of candidates[0].content.parts) {
          if (part.inlineData && part.inlineData.data) {
             return res.json({ result: `data:image/png;base64,${part.inlineData.data}` });
          }
        }
      }
      throw new Error("No image data found in response");
    } catch (e: any) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/remove-background", async (req, res) => {
    try {
      const { imageBase64, mimeType } = req.body;
      if (!imageBase64) {
        return res.status(400).json({ error: 'imageBase64 is required' });
      }

      const model = 'gemini-3-pro-image-preview';
      const resolvedMime = mimeType || getMimeType(imageBase64) || 'image/png';

      const parts = [
        {
          inlineData: {
            mimeType: resolvedMime,
            data: getBase64Data(imageBase64),
          },
        },
        {
          text: `Remove the background from this image completely. 
          Return ONLY the main subject with a fully transparent background (PNG with alpha channel).
          Preserve all fine details including hair, fur, fabric edges, and complex outlines.
          Do NOT add any background, shadow, or color fill — pure transparency only.
          Output ONLY the resulting image.`,
        },
      ];

      const response = await ai.models.generateContent({
        model,
        contents: { parts },
        config: { responseModalities: [Modality.IMAGE] },
      });

      const candidates = response.candidates;
      if (candidates && candidates[0]?.content?.parts) {
        for (const part of candidates[0].content.parts) {
          if (part.inlineData && part.inlineData.data) {
            return res.json({ result: `data:image/png;base64,${part.inlineData.data}` });
          }
        }
      }
      throw new Error("No image data found in response");
    } catch (e: any) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/generate-asset", async (req, res) => {
    try {
      const { prompt, type } = req.body;
      const model = 'gemini-3-pro-image-preview';
      const enhancedPrompt = type === 'logo' 
        ? `A high-quality, professional vector-style logo design of a ${prompt}. Isolated on a pure white background. Minimalist and clean, single distinct logo.`
        : `Professional studio product photography of a single ${prompt}. Ghost mannequin style or flat lay. Front view, isolated on neutral background. High resolution, photorealistic. Single object only, no stacks, no duplicates.`;

      const response = await ai.models.generateContent({
        model,
        contents: { parts: [{ text: enhancedPrompt }] },
        config: { responseModalities: [Modality.IMAGE] },
      });

      const candidates = response.candidates;
      if (candidates && candidates[0]?.content?.parts) {
        for (const part of candidates[0].content.parts) {
          if (part.inlineData && part.inlineData.data) {
             return res.json({ result: `data:image/png;base64,${part.inlineData.data}` });
          }
        }
      }
      throw new Error("No image data found in response");
    } catch(e: any) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/generate-realtime-composite", async (req, res) => {
    try {
      const { compositeImageBase64, prompt = "Make this look like a real photo" } = req.body;
      const model = 'gemini-3-pro-image-preview';

      const parts = [
        {
          inlineData: {
            mimeType: 'image/png',
            data: getBase64Data(compositeImageBase64),
          },
        },
        {
          text: `Input is a rough AR composite. Task: ${prompt}. 
          Render the overlaid object naturally into the scene. 
          Match the lighting, shadows, reflections, and perspective of the background. 
          Keep the background largely as is, but blend the object seamlessly.
          Output ONLY the resulting image.`,
        },
      ];

      const response = await ai.models.generateContent({
        model,
        contents: { parts },
        config: { responseModalities: [Modality.IMAGE] },
      });

      const candidates = response.candidates;
      if (candidates && candidates[0]?.content?.parts) {
        for (const part of candidates[0].content.parts) {
          if (part.inlineData && part.inlineData.data) {
             return res.json({ result: `data:image/png;base64,${part.inlineData.data}` });
          }
        }
      }
      throw new Error("No image data found in response");
    } catch(e: any) {
      console.error(e);
      res.status(500).json({ error: e.message });
    }
  });

  // Vite middleware setup
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    // Vite puts a content hash in these names, so they never change.
    app.use("/assets", express.static(path.join(distPath, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }));
    app.use(express.static(distPath));
    app.use((_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
