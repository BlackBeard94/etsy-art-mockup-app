
export interface MockupPrompt {
  id: number;
  title: string;
  description: string;
  enhancedPrompt: string;
  status: 'pending' | 'generating' | 'completed' | 'error';
  resultUrl?: string;
  frameSize?: 'small' | 'medium' | 'large' | 'gallery';
}

export interface EtsyListingTask {
  id: string;
  sourceUrl: string;
  resultUrl?: string;
  status: 'pending' | 'generating' | 'completed' | 'error';
  model?: string;
}

export interface RedrawTask {
  id: string;
  sourceUrl: string;
  resultUrl?: string;
  status: 'pending' | 'generating' | 'completed' | 'error';
  aspectRatio: string;
  model?: string;
}

export interface ArtAnalysis {
  colors: string[];
  style: string;
  mood: string;
  subject: string;
}

export interface MockupPreferences {
  size: 'Lớn' | 'Vừa' | 'Nhỏ' | 'Tất cả';
  background: 'Nền trắng' | 'Phòng khách' | 'Phòng ngủ' | 'Gallery' | 'Tất cả';
  imageModel: string;
}
