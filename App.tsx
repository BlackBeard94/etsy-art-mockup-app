
// @ts-nocheck
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { ArtAnalysis, MockupPrompt, MockupPreferences, EtsyListingTask, RedrawTask } from './types';
import { analyzeArt, generatePrompts, generateMockupImage, generateEtsyListing, generateVideo, generateVideoMulti, redrawIn4K } from './services/geminiService';

const IMAGE_MODELS = [
  { id: 'gemini-2.5-flash-image', name: 'Gemini 2.5 Flash', quality: '1K' },
  { id: 'gemini-3-pro-image-preview', name: 'Gemini 3 Pro', quality: '4K' },
  { id: 'imagen-4.0-generate-001', name: 'Imagen 4', quality: 'Art' }
];

const VIDEO_MODELS = [
  { id: 'veo-3.1-generate-preview', name: 'Veo Pro (1080p)', speed: 'Slow' },
  { id: 'veo-3.1-fast-generate-preview', name: 'Veo Fast (720p)', speed: 'Fast' }
];

const VIDEO_ANGLES = [
  "Slow Zoom In", "Slow Zoom Out", "Slow Pan Right", "Slow Pan Left",
  "Cinematic Orbit", "Static Close-up", "Top-down View", "Dramatic Tilt Up"
];

const PREF_SIZES: MockupPreferences['size'][] = ['Tất cả', 'Lớn', 'Vừa', 'Nhỏ'];
const PREF_BGS: MockupPreferences['background'][] = ['Tất cả', 'Nền trắng', 'Phòng khách', 'Phòng ngủ', 'Gallery'];

const App: React.FC = () => {
  const [manualApiKeys, setManualApiKeys] = useState<string>(() => localStorage.getItem('manual_api_keys') || '');
  const [showConfig, setShowConfig] = useState(false);
  const [useManualKey, setUseManualKey] = useState<boolean>(() => localStorage.getItem('use_manual_key') === 'true');
  const [error, setError] = useState<string | null>(null);

  const [redrawTasks, setRedrawTasks] = useState<RedrawTask[]>([]);
  const [isRedrawing, setIsRedrawing] = useState(false);
  const [redrawModel, setRedrawModel] = useState(IMAGE_MODELS[1].id);
  const [redrawPrompt, setRedrawPrompt] = useState("");

  const [artSet, setArtSet] = useState<string[]>([]);
  const [prompts, setPrompts] = useState<MockupPrompt[]>([]);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isGeneratingMockups, setIsGeneratingMockups] = useState(false);
  const [mockupPrefs, setMockupPrefs] = useState<MockupPreferences>({
    size: 'Tất cả',
    background: 'Tất cả',
    imageModel: IMAGE_MODELS[0].id
  });

  const [etsyTasks, setEtsyTasks] = useState<EtsyListingTask[]>([]);
  const [isGeneratingEtsy, setIsGeneratingEtsy] = useState(false);
  const [etsyModel, setEtsyModel] = useState(IMAGE_MODELS[1].id);

  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [isVideoLoading, setIsVideoLoading] = useState(false);
  const [standaloneVideoImages, setStandaloneVideoImages] = useState<string[]>([]);
  const [videoPrompt, setVideoPrompt] = useState("Premium gallery cinematic showcase");
  const [videoAngle, setVideoAngle] = useState(VIDEO_ANGLES[0]);
  const [videoModel, setVideoModel] = useState(VIDEO_MODELS[0].id);

  useEffect(() => {
    localStorage.setItem('manual_api_keys', manualApiKeys);
    localStorage.setItem('use_manual_key', useManualKey.toString());
  }, [manualApiKeys, useManualKey]);

  const getActiveKeysPool = () => {
    if (useManualKey && manualApiKeys.trim()) {
      return manualApiKeys.split('\n').map(k => k.trim()).filter(k => k.length > 5);
    }
    return [undefined];
  };

  const handleFileUpload = (e: any, mode: string) => {
    const files = e.target.files; if (!files?.length) return;
    Array.from(files).forEach(file => {
      const fr = new FileReader();
      fr.onloadend = () => {
        const res = fr.result as string;
        if (mode === 'redraw') {
          const img = new Image();
          img.onload = () => setRedrawTasks(p => [...p, { id: Math.random().toString(36).substr(2, 9), sourceUrl: res, status: 'pending', aspectRatio: (img.width/img.height > 1 ? "4:3" : "3:4") }]);
          img.src = res;
        }
        if (mode === 'mockup') setArtSet(p => [...p, res]);
        if (mode === 'etsy') setEtsyTasks(p => [...p, { id: Math.random().toString(36).substr(2, 9), sourceUrl: res, status: 'pending' }]);
        if (mode === 'video') setStandaloneVideoImages(p => [...p, res].slice(0, 3));
      };
      fr.readAsDataURL(file);
    });
  };

  const downloadFile = (url: string, filename: string) => {
    const link = document.createElement('a');
    link.href = url; link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const resetRedraw = () => { setRedrawTasks([]); setError(null); };
  const resetMockups = () => { setArtSet([]); setPrompts([]); setError(null); };
  const resetEtsy = () => { setEtsyTasks([]); setError(null); };
  const resetVideo = () => { setStandaloneVideoImages([]); setVideoUrl(null); setError(null); };

  const handleManualKeyAuth = async () => {
    if (window.aistudio) {
      await window.aistudio.openSelectKey();
      setError(null);
    }
  };

  const handleRedraw = async () => {
    setIsRedrawing(true); setError(null);
    const keys = getActiveKeysPool();
    const pending = redrawTasks.filter(t => t.status === 'pending');
    let kIdx = 0;
    await Promise.all(pending.map(async t => {
      setRedrawTasks(p => p.map(it => it.id === t.id ? { ...it, status: 'generating' } : it));
      try {
        const res = await redrawIn4K(t.sourceUrl, t.aspectRatio, redrawPrompt, redrawModel, keys[kIdx++ % keys.length]);
        setRedrawTasks(p => p.map(it => it.id === t.id ? { ...it, status: 'completed', resultUrl: res } : it));
      } catch (e) { 
        setRedrawTasks(p => p.map(it => it.id === t.id ? { ...it, status: 'error' } : it));
        setError(e.message);
      }
    }));
    setIsRedrawing(false);
  };

  const startMockupWorkflow = async () => {
    if (artSet.length === 0) return;
    setIsAnalyzing(true); setError(null);
    const keys = getActiveKeysPool();
    try {
      const analysis = await analyzeArt(artSet, keys[0]);
      const prs = await generatePrompts(analysis, mockupPrefs, artSet.length > 1, keys[0]);
      setPrompts(prs);
      setIsGeneratingMockups(true);
      let kIdx = 0;
      await Promise.all(prs.map(async p => {
        setPrompts(prev => prev.map(it => it.id === p.id ? { ...it, status: 'generating' } : it));
        try {
          const res = await generateMockupImage(artSet, p.enhancedPrompt, "4:3", mockupPrefs.imageModel, keys[kIdx++ % keys.length]);
          setPrompts(prev => prev.map(it => it.id === p.id ? { ...it, status: 'completed', resultUrl: res } : it));
        } catch (e) {
          setPrompts(prev => prev.map(it => it.id === p.id ? { ...it, status: 'error' } : it));
        }
      }));
    } catch (e: any) { setError(e.message); }
    finally { setIsAnalyzing(false); setIsGeneratingMockups(false); }
  };

  const handleEtsy = async () => {
    setIsGeneratingEtsy(true); setError(null);
    const keys = getActiveKeysPool();
    const pending = etsyTasks.filter(t => t.status === 'pending');
    let kIdx = 0;
    await Promise.all(pending.map(async t => {
      setEtsyTasks(p => p.map(it => it.id === t.id ? { ...it, status: 'generating' } : it));
      try {
        const res = await generateEtsyListing(t.sourceUrl, etsyModel, keys[kIdx++ % keys.length]);
        setEtsyTasks(p => p.map(it => it.id === t.id ? { ...it, status: 'completed', resultUrl: res } : it));
      } catch (e) { 
        setEtsyTasks(p => p.map(it => it.id === t.id ? { ...it, status: 'error' } : it));
        setError(e.message);
      }
    }));
    setIsGeneratingEtsy(false);
  };

  const handleVideo = async () => {
    setIsVideoLoading(true); setError(null);
    const keys = getActiveKeysPool();
    try {
      let res;
      if (standaloneVideoImages.length > 0) {
        res = await generateVideoMulti(standaloneVideoImages, videoPrompt, videoAngle, videoModel, keys[0]);
      } else if (artSet.length > 0) {
        res = await generateVideo(artSet[0], videoPrompt, videoAngle, videoModel, keys[0]);
      } else { throw new Error("Vui lòng tải ảnh lên trước."); }
      setVideoUrl(res);
    } catch (e: any) { setError(e.message); }
    finally { setIsVideoLoading(false); }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-6 font-['Inter']">
      <div className="max-w-[1920px] mx-auto space-y-6 flex flex-col h-[calc(100vh-3rem)]">
        <header className="flex flex-col md:flex-row justify-between items-center border-b border-slate-800 pb-4 gap-4 flex-none">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center font-black text-white text-xl">M</div>
            <h1 className="text-xl font-black tracking-tight uppercase">Mockup<span className="text-blue-500">Studio</span></h1>
          </div>
          <div className="flex items-center gap-4">
             <button onClick={handleManualKeyAuth} className="px-4 py-2 bg-blue-600/20 border border-blue-500/50 rounded-lg text-[9px] font-black uppercase tracking-widest text-blue-400 hover:bg-blue-600 hover:text-white transition-all">
              Xác thực Key Pro
            </button>
            <button onClick={() => setShowConfig(!showConfig)} className="px-4 py-2 bg-slate-800 border border-slate-700 rounded-lg text-[10px] font-black uppercase tracking-widest flex items-center gap-2">
              API Workers {useManualKey && `(${getActiveKeysPool().length})`}
              <span className={`w-2 h-2 rounded-full ${useManualKey ? 'bg-yellow-400' : 'bg-blue-500'}`}></span>
            </button>
          </div>
        </header>

        {showConfig && (
          <div className="bg-slate-900 border border-slate-700 p-6 rounded-2xl animate-in slide-in-from-top-2 flex-none">
            <p className="text-[10px] font-black uppercase text-slate-500 mb-2">Pool API Keys (One per line)</p>
            <textarea value={manualApiKeys} onChange={e => {setManualApiKeys(e.target.value); setUseManualKey(true)}} className="w-full h-24 bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs font-mono text-blue-400 outline-none" placeholder="Dán các Key trả phí vào đây..." />
            <div className="flex flex-wrap gap-2 mt-3">
               <button onClick={() => setUseManualKey(!useManualKey)} className={`px-6 py-2 rounded-lg text-xs font-black uppercase ${useManualKey ? 'bg-yellow-600' : 'bg-slate-800'}`}>
                {useManualKey ? 'Dùng Pool Key' : 'Dùng System Key'}
              </button>
              <a href="https://ai.google.dev/gemini-api/docs/billing" target="_blank" className="text-[9px] text-slate-500 self-center hover:underline">Hướng dẫn bật Billing & Paid Key</a>
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-900/20 border border-red-500/50 rounded-xl text-xs text-red-200 flex justify-between items-center flex-none">
            <span className="flex items-center gap-2">
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7 4a1 1 0 11-2 0 1 1 0 012 0zm-1-9a1 1 0 00-1 1v4a1 1 0 102 0V6a1 1 0 00-1-1z" clipRule="evenodd"/></svg>
              {error}
            </span>
            <button onClick={() => setError(null)} className="text-red-400 hover:text-white uppercase font-black text-[10px]">Đóng</button>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 flex-1 min-h-0 overflow-hidden pb-4">
          
          <section className="bg-slate-900/40 p-5 rounded-[2.5rem] border border-slate-800 flex flex-col gap-4 overflow-hidden relative">
            <div className="flex justify-between items-center">
              <h2 className="text-[10px] font-black uppercase tracking-widest text-emerald-400">4K Remaster</h2>
              <div className="flex gap-2">
                <button onClick={resetRedraw} className="p-1.5 bg-slate-800/50 rounded-lg text-slate-500 hover:text-emerald-400 transition-all" title="Làm mới">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                </button>
                <select value={redrawModel} onChange={e => setRedrawModel(e.target.value)} className="bg-slate-950 text-[9px] font-black p-1.5 rounded-lg border border-slate-800 outline-none">
                  {IMAGE_MODELS.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            </div>
            <label className="block aspect-video border-2 border-dashed border-slate-800 rounded-2xl cursor-pointer hover:border-emerald-500/50 transition-all bg-slate-950/40 relative flex-none">
              <input type="file" multiple className="hidden" onChange={e => handleFileUpload(e, 'redraw')} />
              <div className="absolute inset-0 flex flex-col items-center justify-center text-[9px] font-black text-slate-600 uppercase tracking-widest text-center p-2">
                {redrawTasks.length > 0 ? `${redrawTasks.length} ảnh` : 'Art Nguồn 4K'}
              </div>
            </label>
            <textarea value={redrawPrompt} onChange={e => setRedrawPrompt(e.target.value)} placeholder="Tùy chỉnh nội dung..." className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-[9px] font-medium h-12 focus:ring-1 focus:ring-emerald-500 outline-none resize-none flex-none" />
            <button onClick={handleRedraw} disabled={isRedrawing || redrawTasks.length === 0} className="w-full py-3 bg-emerald-600 rounded-xl font-black uppercase text-[9px] tracking-widest flex-none shadow-lg shadow-emerald-900/20">
              {isRedrawing ? "Processing..." : "Nâng cấp 4K"}
            </button>
            <div className="flex-1 overflow-y-auto space-y-2 pr-1 scrollbar-hide">
              {redrawTasks.map(t => (
                <div key={t.id} className="relative bg-slate-950 rounded-xl border border-slate-800 overflow-hidden group">
                  {t.resultUrl ? (
                    <>
                      <img src={t.resultUrl} className="w-full aspect-square object-cover" />
                      <button onClick={() => downloadFile(t.resultUrl, `4k-${t.id}.jpg`)} className="absolute bottom-2 right-2 p-1.5 bg-emerald-600 rounded-full opacity-0 group-hover:opacity-100 transition-all"><svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg></button>
                    </>
                  ) : <div className="p-3 text-[8px] font-black uppercase text-slate-600">{t.status === 'error' ? 'Failed - Click Auth' : t.status}</div>}
                </div>
              ))}
            </div>
          </section>

          <section className="bg-slate-900/40 p-5 rounded-[2.5rem] border border-slate-800 flex flex-col gap-4 overflow-hidden shadow-xl ring-1 ring-white/5">
            <div className="flex justify-between items-center">
              <h2 className="text-[10px] font-black uppercase tracking-widest text-blue-400">Mockup Studio</h2>
              <div className="flex gap-2">
                <button onClick={resetMockups} className="p-1.5 bg-slate-800/50 rounded-lg text-slate-500 hover:text-blue-400 transition-all" title="Làm mới">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                </button>
                <select value={mockupPrefs.imageModel} onChange={e => setMockupPrefs(p => ({...p, imageModel: e.target.value}))} className="bg-slate-950 text-[9px] font-black p-1.5 rounded-lg border border-slate-800 outline-none">
                  {IMAGE_MODELS.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            </div>
            <label className="block aspect-video border-2 border-dashed border-slate-800 rounded-2xl cursor-pointer hover:border-blue-500/50 transition-all bg-slate-950/40 relative flex-none">
              <input type="file" multiple className="hidden" onChange={e => handleFileUpload(e, 'mockup')} />
              <div className="absolute inset-0 flex flex-col items-center justify-center text-[9px] font-black text-slate-600 uppercase tracking-widest text-center p-2">
                {artSet.length > 0 ? `${artSet.length} tranh` : 'Dán tranh / Bộ tranh'}
              </div>
            </label>
            <div className="grid grid-cols-2 gap-2 flex-none">
              <select value={mockupPrefs.size} onChange={e => setMockupPrefs(p=>({...p, size: e.target.value}))} className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-[9px] font-bold">
                {PREF_SIZES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={mockupPrefs.background} onChange={e => setMockupPrefs(p=>({...p, background: e.target.value}))} className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-[9px] font-bold">
                {PREF_BGS.map(b => <option key={b} value={b}>{b}</option>)}
              </select>
            </div>
            <button onClick={startMockupWorkflow} disabled={isAnalyzing || isGeneratingMockups || artSet.length === 0} className="w-full py-3 bg-blue-600 rounded-xl font-black uppercase text-[9px] tracking-widest flex-none shadow-lg shadow-blue-900/20">
              {isAnalyzing || isGeneratingMockups ? "Processing..." : "Render 10 Mockup"}
            </button>
            <div className="flex-1 overflow-y-auto space-y-2 pr-1 scrollbar-hide">
              {prompts.map(p => (
                <div key={p.id} className="relative bg-slate-950 rounded-xl border border-slate-800 overflow-hidden group">
                  {p.resultUrl ? (
                    <>
                      <img src={p.resultUrl} className="w-full aspect-[4/3] object-cover" />
                      <button onClick={() => downloadFile(p.resultUrl, `mockup-${p.id}.jpg`)} className="absolute bottom-2 right-2 p-1.5 bg-blue-600 rounded-full opacity-0 group-hover:opacity-100 transition-all"><svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg></button>
                    </>
                  ) : <div className="p-3 text-[8px] font-black uppercase text-slate-600">{p.status === 'error' ? 'Failed - Paid Key Required' : p.status}</div>}
                </div>
              ))}
            </div>
          </section>

          <section className="bg-slate-900/40 p-5 rounded-[2.5rem] border border-slate-800 flex flex-col gap-4 overflow-hidden">
            <div className="flex justify-between items-center">
              <h2 className="text-[10px] font-black uppercase tracking-widest text-orange-400">Etsy Listing</h2>
              <div className="flex gap-2">
                <button onClick={resetEtsy} className="p-1.5 bg-slate-800/50 rounded-lg text-slate-500 hover:text-orange-400 transition-all" title="Làm mới">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                </button>
                <select value={etsyModel} onChange={e => setEtsyModel(e.target.value)} className="bg-slate-950 text-[9px] font-black p-1.5 rounded-lg border border-slate-800 outline-none">
                  {IMAGE_MODELS.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            </div>
            <label className="block aspect-video border-2 border-dashed border-slate-800 rounded-2xl cursor-pointer hover:border-orange-500/50 transition-all bg-slate-950/40 relative flex-none">
              <input type="file" multiple className="hidden" onChange={e => handleFileUpload(e, 'etsy')} />
              <div className="absolute inset-0 flex flex-col items-center justify-center text-[9px] font-black text-slate-600 uppercase tracking-widest text-center p-2">
                {etsyTasks.length > 0 ? `${etsyTasks.length} ảnh` : 'Nguồn Listing'}
              </div>
            </label>
            <button onClick={handleEtsy} disabled={isGeneratingEtsy || etsyTasks.length === 0} className="w-full py-3 bg-orange-600 rounded-xl font-black uppercase text-[9px] tracking-widest flex-none shadow-lg shadow-orange-900/20">
              {isGeneratingEtsy ? "Processing..." : "Tạo Etsy Listing"}
            </button>
            <div className="flex-1 overflow-y-auto space-y-2 pr-1 scrollbar-hide">
              {etsyTasks.map(t => (
                <div key={t.id} className="relative bg-slate-950 rounded-xl border border-slate-800 overflow-hidden group">
                  {t.resultUrl ? (
                    <>
                      <img src={t.resultUrl} className="w-full aspect-square object-cover" />
                      <button onClick={() => downloadFile(t.resultUrl, `etsy-${t.id}.jpg`)} className="absolute bottom-2 right-2 p-1.5 bg-orange-600 rounded-full opacity-0 group-hover:opacity-100 transition-all"><svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1m-4-4l-4 4m0 0l-4-4m4 4V4" /></svg></button>
                    </>
                  ) : <div className="p-3 text-[8px] font-black uppercase text-slate-600">{t.status === 'error' ? 'Failed' : t.status}</div>}
                </div>
              ))}
            </div>
          </section>

          <section className="bg-slate-900/40 p-5 rounded-[2.5rem] border border-slate-800 flex flex-col gap-4 overflow-hidden">
            <div className="flex justify-between items-center">
              <h2 className="text-[10px] font-black uppercase tracking-widest text-indigo-400">Veo Cinematic</h2>
              <div className="flex gap-2">
                <button onClick={resetVideo} className="p-1.5 bg-slate-800/50 rounded-lg text-slate-500 hover:text-indigo-400 transition-all" title="Làm mới">
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                </button>
                <select value={videoModel} onChange={e => setVideoModel(e.target.value)} className="bg-slate-950 text-[9px] font-black p-1.5 rounded-lg border border-slate-800 outline-none">
                  {VIDEO_MODELS.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
            </div>
            <label className="block aspect-video border-2 border-dashed border-slate-800 rounded-2xl cursor-pointer hover:border-indigo-500/50 transition-all bg-slate-950/40 relative flex-none">
              <input type="file" multiple className="hidden" onChange={e => handleFileUpload(e, 'video')} />
              <div className="absolute inset-0 flex flex-col items-center justify-center text-[9px] font-black text-slate-600 uppercase tracking-widest text-center p-2">
                {standaloneVideoImages.length > 0 ? `${standaloneVideoImages.length} Frame` : 'Nguồn Art Video'}
              </div>
            </label>
            <div className="grid grid-cols-2 gap-2 flex-none">
              <select value={videoAngle} onChange={e => setVideoAngle(e.target.value)} className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-[9px] font-bold outline-none">
                {VIDEO_ANGLES.map(a => <option key={a} value={a}>{a}</option>)}
              </select>
              <div className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 text-[9px] font-bold text-slate-500 text-center">16:9 Landscape</div>
            </div>
            <textarea value={videoPrompt} onChange={e => setVideoPrompt(e.target.value)} placeholder="Mô tả bối cảnh..." className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-[9px] font-medium h-12 focus:ring-1 focus:ring-indigo-500 outline-none resize-none flex-none" />
            <button onClick={handleVideo} disabled={isVideoLoading || (artSet.length === 0 && standaloneVideoImages.length === 0)} className="w-full py-3 bg-indigo-600 rounded-xl font-black uppercase text-[9px] tracking-widest flex-none shadow-lg shadow-indigo-900/20">
              {isVideoLoading ? "Processing..." : "Tạo Video Pro"}
            </button>
            <div className="flex-1 overflow-hidden relative bg-slate-950 rounded-xl border border-slate-800 min-h-[120px]">
              {videoUrl ? (
                <video src={videoUrl} controls className="w-full h-full object-cover" />
              ) : isVideoLoading ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                  <div className="w-6 h-6 border-2 border-indigo-500 border-t-transparent rounded-full animate-spin"></div>
                  <p className="text-[8px] font-black uppercase tracking-widest animate-pulse">Veo Processing...</p>
                </div>
              ) : <div className="absolute inset-0 flex items-center justify-center opacity-10 text-[8px] font-black uppercase">Video Idle</div>}
            </div>
          </section>

        </div>
      </div>
    </div>
  );
};

export default App;
