
// @ts-nocheck
import { GoogleGenAI, Type, GenerateContentResponse, VideoGenerationReferenceType } from "@google/genai";
import { ArtAnalysis, MockupPrompt, MockupPreferences } from "../types";

// Tạo instance mới mỗi lần gọi để đảm bảo lấy key mới nhất từ môi trường/pool
const createAI = (apiKey?: string) => {
  return new GoogleGenAI({ apiKey: apiKey || process.env.API_KEY });
};

async function resizeImageForVideo(base64: string, maxDim: number = 1024): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let { width, height } = img;
      if (width > height ? width > maxDim : height > maxDim) {
        const s = maxDim / Math.max(width, height);
        width *= s; height *= s;
      }
      canvas.width = width; canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.8).split(',')[1]);
    };
    img.src = base64;
  });
}

async function withRetry<T>(
  fn: () => Promise<T>,
  retries: number = 1,
  delay: number = 3000
): Promise<T> {
  try {
    return await fn();
  } catch (error: any) {
    let errorMsg = error?.message || "";
    let status = error?.status || "";
    
    // Xử lý lỗi đặc thù cho Model Pro/Paid theo yêu cầu hệ thống
    if (errorMsg.includes("Requested entity was not found") || errorMsg.includes("not found") || status === "NOT_FOUND") {
      // Kích hoạt dialog chọn Key của AI Studio nếu có thể
      if (window.aistudio && typeof window.aistudio.openSelectKey === 'function') {
        await window.aistudio.openSelectKey();
        // Sau khi mở dialog, thử lại một lần cuối với instance mới
        return await fn();
      }
      throw new Error("MODEL PRO YÊU CẦU XÁC THỰC: Model này yêu cầu Key từ dự án Google Cloud có Billing. Hãy bấm vào 'Cấu hình Key' và chọn lại Key.");
    }

    if (status === "RESOURCE_EXHAUSTED" || errorMsg.includes("quota")) {
      if (retries > 0) {
        await new Promise(resolve => setTimeout(resolve, delay));
        return withRetry(fn, retries - 1, delay * 2);
      }
      throw new Error("HẾT HẠN MỨC: Key của bạn đã hết quota. Hãy thêm Key mới vào Pool.");
    }

    if (status === "PERMISSION_DENIED" || errorMsg.includes("permission denied")) {
      throw new Error("LỖI QUYỀN TRUY CẬP: Project của bạn chưa kích hoạt Gemini API hoặc model này không khả dụng cho Key hiện tại.");
    }

    throw new Error(errorMsg || "Lỗi không xác định khi kết nối Gemini.");
  }
}

export const analyzeArt = async (imagesBase64: string[], apiKey?: string): Promise<ArtAnalysis & { orientation: string }> => {
  return withRetry(async () => {
    const ai = createAI(apiKey);
    const mainImage = imagesBase64[0];
    const response: GenerateContentResponse = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: {
        parts: [
          { inlineData: { data: mainImage.includes(',') ? mainImage.split(',')[1] : mainImage, mimeType: 'image/jpeg' } },
          { text: "Analyze colors, style, mood. Return JSON." }
        ]
      },
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            colors: { type: Type.ARRAY, items: { type: Type.STRING } },
            style: { type: Type.STRING },
            mood: { type: Type.STRING },
            subject: { type: Type.STRING },
            orientation: { type: Type.STRING },
            recommendedInteriors: { type: Type.ARRAY, items: { type: Type.STRING } }
          },
          required: ["colors", "style", "mood", "subject", "orientation", "recommendedInteriors"]
        }
      }
    });
    return JSON.parse(response.text || '{}');
  });
};

export const generatePrompts = async (analysis: any, prefs: MockupPreferences, isSet: boolean, apiKey?: string): Promise<MockupPrompt[]> => {
  return withRetry(async () => {
    const ai = createAI(apiKey);
    const response: GenerateContentResponse = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: `Generate 10 art mockup ideas. Style: ${analysis.style}, Background: ${prefs.background}. Return JSON ARRAY.`,
      config: {
        responseMimeType: "application/json",
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              frameSize: { type: Type.STRING },
              enhancedPrompt: { type: Type.STRING }
            },
            required: ["title", "description", "frameSize", "enhancedPrompt"]
          }
        }
      }
    });
    return JSON.parse(response.text).map((it, i) => ({ ...it, id: i, status: 'pending' }));
  });
};

export const generateMockupImage = async (imagesBase64: string[], prompt: string, aspectRatio: string, model: string, apiKey?: string): Promise<string> => {
  return withRetry(async () => {
    const ai = createAI(apiKey);
    if (model.includes('imagen')) {
      const res = await ai.models.generateImages({
        model: model,
        prompt: `High-end art mockup: ${prompt}. Realistically display art.`,
        config: { numberOfImages: 1, aspectRatio: aspectRatio as any }
      });
      return `data:image/jpeg;base64,${res.generatedImages[0].image.imageBytes}`;
    }
    const parts = imagesBase64.map(b64 => ({ inlineData: { data: b64.includes(',') ? b64.split(',')[1] : b64, mimeType: 'image/jpeg' } }));
    const response = await ai.models.generateContent({
      model: model,
      contents: { parts: [...parts, { text: `Scene: ${prompt}` }] },
      config: { imageConfig: { aspectRatio: aspectRatio as any, imageSize: model.includes('pro') ? "4K" : "1K" } }
    });
    const part = response.candidates?.[0]?.content?.parts.find(p => p.inlineData);
    if (part) return `data:image/jpeg;base64,${part.inlineData.data}`;
    throw new Error("No image data.");
  });
};

export const generateEtsyListing = async (imageBase64: string, model: string, apiKey?: string): Promise<string> => {
  return withRetry(async () => {
    const ai = createAI(apiKey);
    const cleanB64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    if (model.includes('imagen')) {
      const res = await ai.models.generateImages({
        model: model,
        prompt: "Art product, white background #ffffff, soft shadow.",
        config: { numberOfImages: 1, aspectRatio: "1:1" }
      });
      return `data:image/jpeg;base64,${res.generatedImages[0].image.imageBytes}`;
    }
    const response = await ai.models.generateContent({
      model: model,
      contents: { parts: [{ inlineData: { data: cleanB64, mimeType: 'image/jpeg' } }, { text: "Etsy listing: pure white background #ffffff." }] },
      config: { imageConfig: { aspectRatio: "1:1", imageSize: model.includes('pro') ? "4K" : "1K" } }
    });
    const part = response.candidates?.[0]?.content?.parts.find(p => p.inlineData);
    return `data:image/jpeg;base64,${part.inlineData.data}`;
  });
};

export const redrawIn4K = async (imageBase64: string, aspectRatio: string, prompt: string, model: string, apiKey?: string): Promise<string> => {
  return withRetry(async () => {
    const ai = createAI(apiKey);
    const cleanB64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    const response = await ai.models.generateContent({
      model: model,
      contents: { parts: [{ inlineData: { data: cleanB64, mimeType: 'image/jpeg' } }, { text: `Remaster to 4K quality. ${prompt}` }] },
      config: { imageConfig: { aspectRatio: aspectRatio as any, imageSize: model.includes('pro') ? "4K" : "1K" } }
    });
    const part = response.candidates?.[0]?.content?.parts.find(p => p.inlineData);
    return `data:image/jpeg;base64,${part.inlineData.data}`;
  });
};

export const generateVideo = async (imageBase64: string, prompt: string, angle: string, model: string, apiKey?: string): Promise<string> => {
  return withRetry(async () => {
    const ai = createAI(apiKey);
    const b64 = await resizeImageForVideo(imageBase64, 1280);
    let op = await ai.models.generateVideos({
      model: model,
      prompt: `${angle}. Showcase art: ${prompt}`,
      image: { imageBytes: b64, mimeType: 'image/jpeg' },
      config: { numberOfVideos: 1, resolution: model.includes('fast') ? '720p' : '1080p', aspectRatio: '16:9' }
    });
    while (!op.done) {
      await new Promise(r => setTimeout(r, 10000));
      op = await ai.operations.getVideosOperation({ operation: op });
    }
    const res = await fetch(`${op.response.generatedVideos[0].video.uri}&key=${apiKey || process.env.API_KEY}`);
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  });
};

export const generateVideoMulti = async (images: string[], prompt: string, angle: string, model: string, apiKey?: string): Promise<string> => {
  return withRetry(async () => {
    const ai = createAI(apiKey);
    const refs = await Promise.all(images.slice(0, 3).map(async b64 => ({
      image: { imageBytes: await resizeImageForVideo(b64, 1024), mimeType: 'image/jpeg' },
      referenceType: VideoGenerationReferenceType.ASSET
    })));
    let op = await ai.models.generateVideos({
      model: model,
      prompt: `${angle}. Gallery showcase: ${prompt}`,
      config: { numberOfVideos: 1, referenceImages: refs, resolution: '720p', aspectRatio: '16:9' }
    });
    while (!op.done) {
      await new Promise(r => setTimeout(r, 15000));
      op = await ai.operations.getVideosOperation({ operation: op });
    }
    const res = await fetch(`${op.response.generatedVideos[0].video.uri}&key=${apiKey || process.env.API_KEY}`);
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  });
};
