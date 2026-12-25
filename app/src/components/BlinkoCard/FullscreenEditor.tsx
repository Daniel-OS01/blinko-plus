import { observer } from "mobx-react-lite";
import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { Button, Tooltip } from "@heroui/react";
import { Icon } from "@/components/Common/Iconify/icons";
import { BlinkoEditor } from "@/components/BlinkoEditor";
import { BlinkoStore } from "@/store/blinkoStore";
import { RootStore } from "@/store";
import { eventBus } from "@/lib/event";
import { useMediaQuery } from "usehooks-ts";
import { _ } from "@/lib/lodash";
import { BlinkoItem } from "./index";
import { MarkdownRender } from "@/components/Common/MarkdownRender";
import { FilesAttachmentRender } from "../Common/AttachmentRender";
import { ReferencesContent } from "./referencesContent";
import { useTranslation } from "react-i18next";
import { isPlainClick, type Press } from "./cardClick";
import { DialogStore } from "@/store/module/Dialog";
import { useArticleBack } from "./useArticleBack";

const hasPopover = () => RootStore.Get(DialogStore).preventClose ||
  !!document.querySelector('[role="menu"], [role="listbox"], [aria-expanded="true"][aria-haspopup], .PhotoView-Portal [class*="PhotoView__"]');

interface FullscreenEditorProps {
  blinkoItem: BlinkoItem;
  onClose: () => void;
}

export const FullscreenEditor = observer(({ blinkoItem, onClose }: FullscreenEditorProps) => {
  const isPc = useMediaQuery('(min-width: 768px)');
  const blinko = RootStore.Get(BlinkoStore);
  const { t } = useTranslation();
  const [viewMode, setViewMode] = useState<string>('wysiwyg');
  const [mode, setEditorMode] = useState<'preview' | 'edit'>('edit');
  const [note, setNote] = useState<BlinkoItem>();
  const readOnly = blinkoItem.canEdit === false || note?.canEdit === false;
  const editorMode = readOnly ? 'preview' : mode;
  const canLeave = useRef(() => true);
  const marginPress = useRef<Press | null>(null);
  const editorContainerRef = useRef<HTMLDivElement>(null);
  
  // Clean up fullscreen editor state when closing
  const close = () => {
    blinko.fullscreenEditorNoteId = null;
    onClose();
  };

  const handleClose = () => { if (canLeave.current()) close(); };
  useArticleBack(() => !hasPopover() && canLeave.current(), close);

  // Switch to edit mode
  const handleSwitchToEdit = () => {
    if (!note || readOnly) return;
    // A reference dialog may have selected another note since preview opened.
    blinko.curSelectedNote = _.cloneDeep(note);
    setEditorMode('edit');
  };

  // Switch back to preview mode
  const handleSwitchToPreview = () => {
    if (!note || !canLeave.current()) return;
    const draft = blinko.editContentStorage.list?.find(item => item.id === note.id);
    const current = blinko.curSelectedNote;
    const content = draft?.content ?? (current?.id === note.id ? current?.content : undefined);
    const references = current?.id === note.id ? current?.references : note.references;
    setNote({ ...note, content: content ?? note.content, references });
    setEditorMode('preview');
  };
  

  // Set default view mode to wysiwyg when opening editor in edit mode
  useEffect(() => {
    if (editorMode === 'edit') {
      const originalMode = localStorage.getItem('blinko-editor-view-mode');
      localStorage.setItem('blinko-editor-view-mode', 'wysiwyg');
      setViewMode('wysiwyg');
      
      // Listen for view mode changes
      const handleViewModeChange = (mode: string) => {
        setViewMode(mode);
      };
      eventBus.on('editor:setViewMode', handleViewModeChange);
      
      return () => {
        if (originalMode) {
          localStorage.setItem('blinko-editor-view-mode', originalMode);
        } else {
          localStorage.removeItem('blinko-editor-view-mode');
        }
        eventBus.off('editor:setViewMode', handleViewModeChange);
      };
    }
  }, [editorMode]);

  // Vditor reads the selected note on mount. Never replace it after typing starts.
  useEffect(() => {
    let active = true;
    const open = async () => {
      const detail = blinkoItem.id
        ? await blinko.noteDetail.call({ id: blinkoItem.id }).catch(() => {
          console.warn('Article detail unavailable. Showing cached preview.');
          return undefined;
        })
        : undefined;
      if (!active) return;
      // A failed fetch cannot establish edit access. Keep the cached preview available.
      if (!detail || detail.id !== blinkoItem.id) {
        setNote({ ...blinkoItem, canEdit: false });
        return;
      }
      blinko.curSelectedNote = _.cloneDeep(detail);
      setNote(detail);
    };
    void open();
    return () => { active = false; };
  }, [blinkoItem.id]);

  // Handle ESC key to close editor
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !hasPopover()) {
        // In edit mode, ESC goes back to preview mode first
        if (editorMode === 'edit') {
          handleSwitchToPreview();
          return;
        }
        // In preview mode, ESC closes the fullscreen view
        handleClose();
      }
    };

    document.addEventListener('keydown', handleEscape, true); // Use capture phase to check before PhotoView
    // Hide mobile navigation bars
    const mobileHeader = document.querySelector('.blinko-mobile-header') as HTMLElement;
    const bottomBar = document.querySelector('.blinko-bottom-bar') as HTMLElement;
    if (mobileHeader) mobileHeader.style.display = 'none';
    if (bottomBar) bottomBar.style.display = 'none';

    return () => {
      document.removeEventListener('keydown', handleEscape, true);
      // Restore navigation bars
      if (mobileHeader) mobileHeader.style.display = '';
      if (bottomBar) bottomBar.style.display = '';
    };
  }, [onClose, editorMode, note]);

  // Determine max width based on view mode
  const maxWidth = viewMode === 'sv' ? '1200px' : '1000px';
  const isLongText = (blinkoItem?.content?.length ?? 0) > 1000;


  const editorContent = (
    <div 
      className="fixed inset-0 z-50 bg-background overflow-hidden"
      onPointerDownCapture={(e) => {
        marginPress.current = e.target === e.currentTarget.firstElementChild && !hasPopover()
          ? { x: e.clientX, y: e.clientY } : null;
        if (editorContainerRef.current && !editorContainerRef.current.contains(e.target as Node)) {
          e.stopPropagation();
        }
      }}
      onTouchStartCapture={(e) => {
        // Only stop propagation if event is not from editor container (to prevent drag on background)
        // Allow events from editor container to work normally
        if (editorContainerRef.current && !editorContainerRef.current.contains(e.target as Node)) {
          e.stopPropagation();
        }
      }}
      style={{ 
        position: 'fixed', 
        top: 0, 
        left: 0, 
        right: 0, 
        bottom: 0
      }}
    >
      <div className="h-full flex" onClick={e => {
        const start = marginPress.current;
        marginPress.current = null;
        if (start && e.target === e.currentTarget && isPlainClick(e, start) && window.getSelection()?.isCollapsed) {
          handleClose();
        }
      }}>
        <div 
          ref={editorContainerRef}
          className={`w-full mx-auto  h-full flex ${isPc ? 'flex-col px-4' : 'flex-col p-2'}`} 
          style={{ maxWidth }}
          onClick={(e) => {
            // Stop propagation to prevent closing when clicking inside editor
            e.stopPropagation();
          }}
        >
          {/* Top header with back button and toolbar (PC only) */}
          {isPc && (
            <div className="flex items-center justify-between py-4 flex-shrink-0 border-b border-border">
              <Button
                isIconOnly
                variant="light"
                size="sm"
                onPress={handleClose}
                className="text-foreground hover:bg-default-100"
              >
                <Icon icon="tabler:arrow-left" width={20} height={20} />
              </Button>
              <div className="flex-1 flex justify-end ml-2 gap-2">
                {readOnly || !note ? null : editorMode === 'preview' ? (
                  <Tooltip content={t('edit')}>
                    <Button
                      isIconOnly
                      variant="light"
                      size="sm"
                      onPress={handleSwitchToEdit}
                      className="text-foreground hover:bg-default-100"
                    >
                      <Icon icon="tabler:edit" width={20} height={20} />
                    </Button>
                  </Tooltip>
                ) : (
                  <Tooltip content={t('preview')}>
                    <Button
                      isIconOnly
                      variant="light"
                      size="sm"
                      onPress={handleSwitchToPreview}
                      className="text-foreground hover:bg-default-100"
                    >
                      <Icon icon="tabler:eye" width={20} height={20} />
                    </Button>
                  </Tooltip>
                )}
                {editorMode === 'edit' && (
                  <div id={`editor-top-toolbar-${blinkoItem.id}`} className="flex justify-end"></div>
                )}
              </div>
            </div>
          )}
          
          {!note ? (
            // Show the card immediately while detail and edit permissions load.
            <div aria-busy="true" className="flex-1 min-h-0 overflow-y-auto py-4 whitespace-pre-wrap break-words [unicode-bidi:plaintext]">
              {blinkoItem.content || t('loading')}
            </div>
          ) : editorMode === 'preview' ? (
            /* Preview mode - render with MarkdownRender */
            <div
              className="flex-1 overflow-y-auto min-h-0 py-4"
              style={{ height: isPc ? 'calc(100vh - 100px)' : 'calc(100vh - 80px)' }}
              onDoubleClick={readOnly ? undefined : handleSwitchToEdit}
            >
              <MarkdownRender
                content={note.content}
                isShareMode={readOnly}
                onChange={readOnly ? undefined : (newContent) => {
                  setNote({ ...note, content: newContent });
                  if (blinko.curSelectedNote?.id === note.id && blinko.curSelectedNote) {
                    blinko.curSelectedNote.content = newContent;
                  }
                  if (!note.id) return;
                  const writer = blinko.autosaves.open(note.id, note.content ?? '');
                  writer.stage({
                    content: newContent, type: note.type,
                    references: note.references?.map(ref => ref.toNoteId),
                    attachments: [],
                  });
                  blinkoItem.content = newContent;
                  writer.finish();
                }}
                largeSpacing={true}
              />
              {/* A link added in this editor has no title to show yet. */}
              <ReferencesContent blinkoItem={{ ...note, references: note.references?.filter(ref => ref.toNote) }} className="my-4" />
              <div className={blinkoItem.attachments?.length != 0 ? 'my-2' : ''}>
                <FilesAttachmentRender files={note.attachments ?? []} preview />
              </div>
            </div>
          ) : (
            /* Edit mode - render with BlinkoEditor */
            <div 
              className={`flex-1 overflow-hidden flex flex-col min-h-0 ${isLongText ? 'editor-long-text' : ''}`} 
              style={{ height: isPc ? 'calc(100vh - 100px)' : 'calc(100vh - 80px)', paddingBottom: isPc ? '20px' : '0' }}
            >
              <BlinkoEditor
                key={`editor-${blinkoItem.id}`}
                canLeave={canLeave}
                mode="edit"
                onSended={close}
                withoutOutline={true}
                showTopToolbar={true}
              />
            </div>
          )}

          {/* Bottom toolbar with back button (Mobile only) */}
          {!isPc && (
            <div className="flex items-center justify-between py-3 px-2 flex-shrink-0 border-t border-border bg-background" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
              <Button
                isIconOnly
                variant="light"
                size="sm"
                onPress={handleClose}
                className="text-foreground hover:bg-default-100"
              >
                <Icon icon="tabler:arrow-left" width={20} height={20} />
              </Button>
              <div className="flex-1 flex justify-end ml-2 gap-2">
                {readOnly || !note ? null : editorMode === 'preview' ? (
                  <Tooltip content={t('edit')}>
                    <Button
                      isIconOnly
                      variant="light"
                      size="sm"
                      onPress={handleSwitchToEdit}
                      className="text-foreground hover:bg-default-100"
                    >
                      <Icon icon="tabler:edit" width={20} height={20} />
                    </Button>
                  </Tooltip>
                ) : (
                  <Tooltip content={t('preview')}>
                    <Button
                      isIconOnly
                      variant="light"
                      size="sm"
                      onPress={handleSwitchToPreview}
                      className="text-foreground hover:bg-default-100"
                    >
                      <Icon icon="tabler:eye" width={20} height={20} />
                    </Button>
                  </Tooltip>
                )}
                {editorMode === 'edit' && (
                  <div id={`editor-top-toolbar-${blinkoItem.id}`} className="flex justify-end"></div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  // Use Portal to render outside of any parent container constraints
  return createPortal(editorContent, document.body);
});
