import React, { useEffect, useState } from 'react';
import { Eye, Plus, Upload, X } from 'lucide-react';
import { useApp } from '@/context/AppContext';
import { StoryItem } from '@/types';
import { fileToDataUrl } from '@/utils/formatters';
import { FramedAvatar } from './AvatarView';

interface StoriesBarProps {
  externalOpenCreate?: boolean;
  onCloseExternalCreate?: () => void;
}

export const StoriesBar: React.FC<StoriesBarProps> = ({
  externalOpenCreate = false,
  onCloseExternalCreate,
}) => {
  const { me, stories, appTheme, publishStory, markStoryViewed, showToast } = useApp();
  const [viewerList, setViewerList] = useState<StoryItem[]>([]);
  const [viewerIdx, setViewerIdx] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [newImg, setNewImg] = useState('');
  const [newCaption, setNewCaption] = useState('');
  const [publishing, setPublishing] = useState(false);

  useEffect(() => {
    if (externalOpenCreate) setShowCreate(true);
  }, [externalOpenCreate]);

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

  const closeCreate = () => {
    setShowCreate(false);
    onCloseExternalCreate?.();
  };

  const handlePublish = async () => {
    if (!newImg || publishing) return;
    setPublishing(true);
    try {
      await publishStory(newImg, newCaption);
      closeCreate();
      setNewImg('');
      setNewCaption('');
      showToast('История опубликована', 'Доступна 24 часа', 'success');
    } catch (e: any) {
      showToast('Ошибка', e?.message || '', 'error');
    } finally {
      setPublishing(false);
    }
  };

  return (
    <>
      {/* Render horizontal avatars ONLY when active stories exist (zero clutter when empty!) */}
      {grouped.length > 0 && (
        <div
          style={{
            display: 'flex',
            gap: 10,
            overflowX: 'auto',
            padding: '4px 12px 8px',
            borderBottom: `1px solid ${appTheme.border}`,
          }}
        >
          {grouped.map((g) => (
            <button
              type="button"
              key={g.uid}
              onClick={() => {
                setViewerList(g.items);
                setViewerIdx(0);
              }}
              style={{
                background: 'transparent', border: 'none', cursor: 'pointer',
                display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, minWidth: 44,
              }}
            >
              <div
                style={{
                  padding: 2,
                  borderRadius: '50%',
                  background: g.hasUnseen
                    ? `linear-gradient(135deg, ${appTheme.accent}, #5288c1)`
                    : 'rgba(255,255,255,0.16)',
                }}
              >
                <FramedAvatar uri={g.avatar} name={g.nick} size={34} />
              </div>
              <span
                style={{
                  fontSize: 10.5, color: appTheme.textSub,
                  maxWidth: 46, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}
              >
                {g.uid === me?.uid ? 'Вы' : g.nick}
              </span>
            </button>
          ))}
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            title="Добавить историю"
            style={{
              background: 'transparent', border: 'none', cursor: 'pointer',
              display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3, minWidth: 40,
            }}
          >
            <div
              style={{
                width: 38, height: 38, borderRadius: '50%',
                border: `1.5px dashed ${appTheme.textSub}`,
                display: 'flex', alignItems: 'center', justifyContent: 'center', color: appTheme.textSub,
              }}
            >
              <Plus size={15} />
            </div>
            <span style={{ fontSize: 10.5, color: appTheme.textSub }}>Ещё</span>
          </button>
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
              width: 420, maxWidth: '92vw', maxHeight: '86vh', background: '#0e1621',
              borderRadius: 16, overflow: 'hidden', border: `1px solid ${appTheme.border}`,
              display: 'flex', flexDirection: 'column',
            }}
          >
            <div style={{ display: 'flex', gap: 4, padding: '10px 12px 6px' }}>
              {viewerList.map((st, idx) => (
                <div
                  key={st.id}
                  style={{ flex: 1, height: 3, borderRadius: 2, background: idx <= viewerIdx ? appTheme.accent : 'rgba(255,255,255,0.2)' }}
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
              <button type="button" onClick={() => setViewerList([])} style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>
            <div style={{ position: 'relative', flex: 1, minHeight: 320, background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <img src={activeStory.imageUrl} alt="" style={{ maxWidth: '100%', maxHeight: '64vh', objectFit: 'contain' }} />
              {viewerIdx > 0 && (
                <button
                  type="button"
                  onClick={() => setViewerIdx((i) => i - 1)}
                  style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', background: 'rgba(0,0,0,0.5)', color: '#fff', border: 'none', borderRadius: '50%', width: 34, height: 34, cursor: 'pointer' }}
                >‹</button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (viewerIdx + 1 < viewerList.length) setViewerIdx((i) => i + 1);
                  else setViewerList([]);
                }}
                style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', background: 'rgba(0,0,0,0.5)', color: '#fff', border: 'none', borderRadius: '50%', width: 34, height: 34, cursor: 'pointer' }}
              >›</button>
            </div>
            {activeStory.caption && (
              <div style={{ padding: 12, color: '#f8fafc', fontSize: 13, textAlign: 'center', background: 'rgba(255,255,255,0.04)' }}>
                {activeStory.caption}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Create Story */}
      {showCreate && (
        <div
          onClick={closeCreate}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)', zIndex: 1350, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ width: 380, background: appTheme.glassStrong, border: `1px solid ${appTheme.border}`, borderRadius: 16, padding: 18 }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
              <span style={{ color: appTheme.text, fontWeight: 700, fontSize: 15 }}>Новая история</span>
              <button type="button" onClick={closeCreate} style={{ background: 'transparent', border: 'none', color: appTheme.textSub, cursor: 'pointer' }}>
                <X size={18} />
              </button>
            </div>
            <label
              style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                height: 180, borderRadius: 12, border: `1.5px dashed ${appTheme.border}`,
                cursor: 'pointer', overflow: 'hidden', marginBottom: 10, background: 'rgba(0,0,0,0.2)',
              }}
            >
              {newImg ? (
                <img src={newImg} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
              ) : (
                <div style={{ color: appTheme.textSub, fontSize: 13, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                  <Upload size={22} />
                  <span>Выбрать фото</span>
                </div>
              )}
              <input type="file" accept="image/*" style={{ display: 'none' }} onChange={async (e) => { const f = e.target.files?.[0]; if (f) setNewImg(await fileToDataUrl(f)); }} />
            </label>
            <input
              type="text"
              placeholder="Подпись..."
              value={newCaption}
              onChange={(e) => setNewCaption(e.target.value)}
              style={{ width: '100%', padding: '9px 12px', borderRadius: 10, background: appTheme.glassInput, border: `none`, color: appTheme.text, fontSize: 13, marginBottom: 12 }}
            />
            <button
              type="button"
              disabled={!newImg || publishing}
              onClick={handlePublish}
              style={{ width: '100%', padding: 10, borderRadius: 10, border: 'none', background: newImg ? appTheme.accent : 'rgba(255,255,255,0.1)', color: newImg ? '#0e1621' : appTheme.textSub, fontWeight: 700, cursor: 'pointer' }}
            >
              {publishing ? 'Публикация...' : 'Опубликовать'}
            </button>
          </div>
        </div>
      )}
    </>
  );
};
