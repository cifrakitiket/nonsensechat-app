import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Eye, Plus, Upload, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { StoryItem } from '@/types';
import { fileToDataUrl } from '@/utils/formatters';
import { FramedAvatar } from './AvatarView';

interface StoriesBarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export const StoriesBar: React.FC<StoriesBarProps> = ({ collapsed, onToggleCollapse }) => {
  const { me, stories, appTheme, publishStory, markStoryViewed, showToast } = useApp();
  const [viewerList, setViewerList] = useState<StoryItem[]>([]);
  const [viewerIdx, setViewerIdx] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [newImg, setNewImg] = useState('');
  const [newCaption, setNewCaption] = useState('');
  const [publishing, setPublishing] = useState(false);

  const grouped = React.useMemo(() => {
    const map = new Map<string, { uid: string; nick: string; avatar?: string; items: StoryItem[]; hasUnseen: boolean }>();
    for (const s of stories) {
      const seen = me?.uid ? !!s.views?.[me.uid] : true;
      const cur = map.get(s.uid);
      if (cur) {
        cur.items.push(s);
        if (!seen) cur.hasUnseen = true;
      } else {
        map.set(s.uid, { uid: s.uid, nick: s.nick, avatar: s.avatar, items: [s], hasUnseen: !seen });
      }
    }
    return Array.from(map.values());
  }, [stories, me?.uid]);

  const activeStory = viewerList[viewerIdx] || null;

  useEffect(() => {
    if (activeStory && me?.uid && !activeStory.views?.[me.uid]) {
      markStoryViewed(activeStory.id);
    }
  }, [activeStory?.id, me?.uid]);

  const handlePublish = async () => {
    if (!newImg || publishing) return;
    setPublishing(true);
    try {
      await publishStory(newImg, newCaption);
      setShowCreate(false);
      setNewImg('');
      setNewCaption('');
      showToast('История опубликована ✨', 'Доступна 24 часа', 'success');
    } catch (e: any) {
      showToast('Ошибка', e?.message || 'Не удалось опубликовать историю', 'error');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <div style={{ borderBottom: `1px solid ${appTheme.border}`, padding: '6px 10px' }}>
      <div
        onClick={onToggleCollapse}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          cursor: 'pointer',
          padding: '2px 2px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ color: appTheme.textSub, fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>
            Истории ({grouped.length})
          </span>
          {collapsed && grouped.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', marginLeft: 4 }}>
              {grouped.slice(0, 4).map((g, idx) => (
                <div key={g.uid} style={{ marginLeft: idx === 0 ? 0 : -7, borderRadius: '50%', border: `1.5px solid ${g.hasUnseen ? appTheme.accent : appTheme.border}` }}>
                  <FramedAvatar uri={g.avatar} name={g.nick} size={18} />
                </div>
              ))}
            </div>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setShowCreate(true);
            }}
            title="Добавить историю"
            style={{
              background: appTheme.accentSoft, color: appTheme.accent, border: 'none',
              borderRadius: 999, padding: '2px 7px', fontSize: 10.5, fontWeight: 700,
              cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 3,
            }}
          >
            <Plus size={11} /> Моя
          </button>
          <span style={{ color: appTheme.textSub, display: 'inline-flex' }}>
            {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </span>
        </div>
      </div>

      {!collapsed && (
        <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingTop: 8, paddingBottom: 4 }}>
          {grouped.length === 0 ? (
            <div
              onClick={() => setShowCreate(true)}
              style={{ fontSize: 11.5, color: appTheme.textSub, cursor: 'pointer', padding: '4px 0' }}
            >
              Нет активных историй — нажмите «+ Моя», чтобы выложить фото ✨
            </div>
          ) : (
            grouped.map((g) => (
              <button
                type="button"
                key={g.uid}
                onClick={() => {
                  setViewerList(g.items);
                  setViewerIdx(0);
                }}
                style={{
                  background: 'transparent', border: 'none', cursor: 'pointer',
                  display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, minWidth: 50,
                }}
              >
                <div
                  style={{
                    padding: 2,
                    borderRadius: '50%',
                    background: g.hasUnseen
                      ? `linear-gradient(135deg, ${appTheme.accent}, #ec4899)`
                      : 'rgba(255,255,255,0.16)',
                  }}
                >
                  <FramedAvatar uri={g.avatar} name={g.nick} size={40} />
                </div>
                <span
                  style={{
                    fontSize: 10.5, fontWeight: 600, color: appTheme.text,
                    maxWidth: 52, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}
                >
                  {g.uid === me?.uid ? 'Вы' : g.nick}
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {/* Story Viewer */}
      {activeStory && (
        <div
          onClick={() => setViewerList([])}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.88)', zIndex: 1350,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 420, maxWidth: '92vw', maxHeight: '86vh', background: '#0b0f1a',
              borderRadius: 22, overflow: 'hidden', border: `1px solid ${appTheme.border}`,
              display: 'flex', flexDirection: 'column',
            }}
          >
            <div style={{ display: 'flex', gap: 4, padding: '10px 12px 6px' }}>
              {viewerList.map((st, idx) => (
                <div
                  key={st.id}
                  style={{
                    flex: 1, height: 3, borderRadius: 2,
                    background: idx <= viewerIdx ? appTheme.accent : 'rgba(255,255,255,0.2)',
                  }}
                />
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '4px 14px 10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <FramedAvatar uri={activeStory.avatar} name={activeStory.nick} size={32} />
                <div>
                  <div style={{ color: '#fff', fontSize: 13, fontWeight: 700 }}>{activeStory.nick}</div>
                  <div style={{ color: appTheme.textSub, fontSize: 11, display: 'flex', alignItems: 'center', gap: 4 }}>
                    <Eye size={11} /> {Object.keys(activeStory.views || {}).length}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setViewerList([])}
                style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer' }}
              >
                <X size={20} />
              </button>
            </div>
            <div style={{ position: 'relative', flex: 1, minHeight: 320, background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <img src={activeStory.imageUrl} alt="" style={{ maxWidth: '100%', maxHeight: '64vh', objectFit: 'contain' }} />
              {viewerIdx > 0 && (
                <button
                  type="button"
                  onClick={() => setViewerIdx((i) => i - 1)}
                  style={{
                    position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)',
                    background: 'rgba(0,0,0,0.5)', color: '#fff', border: 'none', borderRadius: '50%',
                    width: 34, height: 34, cursor: 'pointer',
                  }}
                >
                  ‹
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (viewerIdx + 1 < viewerList.length) setViewerIdx((i) => i + 1);
                  else setViewerList([]);
                }}
                style={{
                  position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
                  background: 'rgba(0,0,0,0.5)', color: '#fff', border: 'none', borderRadius: '50%',
                  width: 34, height: 34, cursor: 'pointer',
                }}
              >
                ›
              </button>
            </div>
            {activeStory.caption && (
              <div style={{ padding: 12, color: '#f8fafc', fontSize: 13, textAlign: 'center', background: 'rgba(255,255,255,0.04)' }}>
                {activeStory.caption}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Story Modal */}
      {showCreate && (
        <div
          onClick={() => setShowCreate(false)}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)', zIndex: 1350,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 380, background: appTheme.glassStrong, border: `1px solid ${appTheme.border}`,
              borderRadius: 20, padding: 18, backdropFilter: 'blur(20px)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
              <span style={{ color: appTheme.text, fontWeight: 800, fontSize: 15 }}>Новая история (24 ч)</span>
              <button type="button" onClick={() => setShowCreate(false)} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <label
              style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                height: 180, borderRadius: 14, border: `1.5px dashed ${appTheme.border}`,
                cursor: 'pointer', overflow: 'hidden', marginBottom: 10, background: 'rgba(0,0,0,0.2)',
              }}
            >
              {newImg ? (
                <img src={newImg} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
              ) : (
                <div style={{ color: appTheme.textSub, fontSize: 13, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  <Upload size={24} />
                  <span>Выбрать фото (обработает Python Pillow)</span>
                </div>
              )}
              <input
                type="file"
                accept="image/*"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setNewImg(await fileToDataUrl(f));
                }}
              />
            </label>
            <input
              type="text"
              placeholder="Подпись к истории..."
              value={newCaption}
              onChange={(e) => setNewCaption(e.target.value)}
              style={{
                width: '100%', padding: '9px 12px', borderRadius: 10, background: appTheme.glassInput,
                border: `1px solid ${appTheme.border}`, color: appTheme.text, fontSize: 13, marginBottom: 12,
              }}
            />
            <button
              type="button"
              disabled={!newImg || publishing}
              onClick={handlePublish}
              style={{
                width: '100%', padding: 10, borderRadius: 10, border: 'none',
                background: newImg ? appTheme.accent : 'rgba(255,255,255,0.1)',
                color: newImg ? '#000' : appTheme.textSub, fontWeight: 800, cursor: 'pointer',
              }}
            >
              {publishing ? 'Публикация...' : 'Опубликовать историю'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
