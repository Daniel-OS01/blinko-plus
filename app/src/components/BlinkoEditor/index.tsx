import { useTranslation } from 'react-i18next';
import { applyLinkEdits, type LinkEdits, type Snapshot } from '@/store/noteAutosave'
import { observer } from "mobx-react-lite"
import Editor from "../Common/Editor"
import type { Autosave } from "../Common/Editor/useAutosave"
import { RootStore } from "@/store"
import { BlinkoStore } from "@/store/blinkoStore"
import dayjs from "@/lib/dayjs"
import { useEffect, useRef } from "react"
import { NoteType } from "@shared/lib/types"
import { useLocation, useNavigate, useSearchParams } from "react-router-dom"

type IProps = {
  canLeave?: { current: () => boolean },
  mode: 'create' | 'edit',
  onSended?: () => void,
  onHeightChange?: (height: number) => void,
  height?: number,
  isInDialog?: boolean,
  withoutOutline?: boolean,
  initialData?: { file?: File, text?: string },
  showTopToolbar?: boolean
}

export const BlinkoEditor = observer(({ canLeave, mode, onSended, onHeightChange, isInDialog, withoutOutline, initialData, showTopToolbar = false }: IProps) => {
  const { t } = useTranslation();
  const isCreateMode = mode == 'create'
  const blinko = RootStore.Get(BlinkoStore)
  // Keep this editor bound to its original target if another dialog changes selection.
  const editNote = useRef(isCreateMode ? null : blinko.curSelectedNote).current
  const base = useRef(editNote?.content ?? '').current
  // Unmounting after sign out flushes the text once more. It must not reach the next account.
  const owner = useRef(blinko.autosaves.owner()).current
  const isOwner = () => blinko.autosaves.owner() === owner
  const draft = useRef(isCreateMode ? blinko.autosaves.draft() : editNote?.id ? blinko.autosaves.draft(editNote.id) : undefined).current
  const writer = useRef<ReturnType<typeof blinko.autosaves.open> | null>(null)
  const getWriter = () => {
    if (!isCreateMode && !editNote?.id) throw new Error(t('note-not-found'))
    return writer.current ??= blinko.autosaves.open(editNote?.id, base)
  }
  // Some lists return notes without their links. An empty list then means unknown, not removed.
  const storedLinks = draft?.references ?? editNote?.references?.map(i => i.toNoteId)
  const linksKnown = useRef(isCreateMode || !!storedLinks)
  const originReference = useRef(isCreateMode ? draft?.references : applyLinkEdits(storedLinks ?? [], draft?.linkEdits)).current
  // Every link shown before the links were known. One that is gone again was removed.
  const seenLinks = useRef(new Set([...draft?.linkEdits?.added ?? [], ...draft?.linkEdits?.removed ?? []])).current
  const getLinkEdits = (shown: number[]): LinkEdits | undefined => {
    shown.forEach(id => seenLinks.add(id))
    return seenLinks.size ? { added: shown, removed: [...seenLinks].filter(id => !shown.includes(id)) } : undefined
  }
  const showLinks = useRef<Parameters<NonNullable<Autosave['links']>>[0] | null>(null)
  const loadingLinks = useRef(false)
  const loadLinks = async () => {
    if (linksKnown.current || loadingLinks.current || !showLinks.current || !editNote?.id) return
    loadingLinks.current = true
    try {
      const links = await blinko.autosaves.links(editNote.id)
      if (!isOwner()) return
      showLinks.current(shown => applyLinkEdits(links, getLinkEdits(shown)))
      linksKnown.current = true
    } catch (error) {
      // The save of a link change loads them again.
      console.error(error)
    } finally {
      loadingLinks.current = false
    }
  }
  const withKnownLinks = (snapshot: Snapshot): Snapshot => {
    if (linksKnown.current) {
      // The note is what the next editor opens with, for example after a preview.
      const links = editNote?.references
      if (editNote && snapshot.references) {
        editNote.references = snapshot.references.map(id => links?.find(link => link.toNoteId === id) ?? { toNoteId: id })
      }
      return snapshot
    }
    const linkEdits = getLinkEdits(snapshot.references ?? [])
    if (linkEdits) void loadLinks()
    return { ...snapshot, references: undefined, linkEdits }
  }
  // Files of a recovered edit that never reached the note.
  const editFiles = useRef((() => {
    const files = editNote?.attachments
    const unsent = isCreateMode ? [] : (draft?.attachments ?? []).filter(file => !files?.some(i => i.path === file.path))
    return unsent.length ? [...files ?? [], ...unsent] : undefined
  })()).current
  const finish = () => {
    const current = writer.current
    if (!current) return
    current.finish()
    writer.current = null
    if (isCreateMode && current.saved && isOwner()) {
      blinko.noteContent = ''
      blinko.createContentStorage.save({ content: '' })
      blinko.createAttachmentsStorage.clear()
    }
    if (current.saved) blinko.updateTicker++
  }
  const editorRef = useRef<any>(null)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const location = useLocation()

  const store = RootStore.Local(() => ({
    get noteContent() {
      if (isCreateMode) {
        try {
          const local = blinko.createContentStorage.value
          const blinkoContent = blinko.noteContent
          return local?.content != '' ? local?.content : blinkoContent
        } catch (error) {
          return ''
        }
      } else {
        try {
          if (!editNote) return '';
          const local = blinko.editContentStorage.list?.find(i => Number(i.id) == Number(editNote.id))
          const blinkoContent = editNote.content ?? ''
          return local?.content ?? blinkoContent
        } catch (error) {
          return ''
        }
      }
    },
    set noteContent(v: string) {
      if (!isOwner()) return
      if (isCreateMode) {
        try {
          blinko.noteContent = v
          blinko.createContentStorage.save({ content: v })
        } catch (error) {
          console.error(error)
        }
      } else {
        try {
          if (!editNote) return;
          editNote.content = v
          const hasLocal = blinko.editContentStorage.list?.find(i => Number(i.id) == Number(editNote.id))
          if (hasLocal) {
            hasLocal.content = v
            blinko.editContentStorage.save()
          } else {
            blinko.editContentStorage.push({ content: v, id: Number(editNote.id) })
          }
        } catch (error) {
          console.error(error)
        }
      }
    },
    get files(): any {
      if (mode == 'create') {
        const attachments = blinko.createAttachmentsStorage.list
        if (attachments.length) {
          return (attachments)
        } else {
          return []
        }
      } else {
        return editFiles ?? editNote?.attachments
      }
    }
  }))

  useEffect(() => {
    blinko.isCreateMode = mode == 'create'
    if (mode == 'create') {
      if (isInDialog) {
        document.documentElement.style.setProperty('--min-editor-height', `50vh`)
      }
      const local = blinko.createContentStorage.value
      if (local && local.content != '') {
        blinko.noteContent = local.content
      }
      // Continue the recovered draft, so further typing updates the same note.
      if (draft) getWriter().attach()
    } else {
      document.documentElement.style.setProperty('--min-editor-height', `unset`)
      try {
        if (!editNote) return;
        const local = blinko.editContentStorage.list?.find(i => Number(i.id) == Number(editNote.id))
        if (local) {
          editNote.content = local.content
        }
      } catch (error) {
        console.error(error)
      }
    }
  }, [mode])

  // Use Tauri hotkey hook


  return <div className={`h-full flex flex-col ${withoutOutline ? '' : ''}`} ref={editorRef} id='global-editor' data-tauri-drag-region onClick={() => {
    blinko.isCreateMode = mode == 'create'
  }}>
    <Editor
      canLeave={canLeave}
      autosave={{
        stage: (snapshot: Snapshot) => getWriter().stage(withKnownLinks(snapshot)),
        flush: () => { void writer.current?.flush() },
        finish,
        links: show => {
          showLinks.current = show
          void loadLinks()
        },
      }}
      mode={mode}
      originFiles={store.files}
      originReference={originReference}
      content={store.noteContent}
      onChange={v => {
        store.noteContent = v
      }}
      withoutOutline={withoutOutline}
      initialData={initialData}
      showTopToolbar={showTopToolbar}
      onHeightChange={() => {
        onHeightChange?.(editorRef.current?.clientHeight ?? 75)
        if (editorRef.current) {
          const editorElement = document.getElementById('global-editor');
          if (editorElement && editorElement.children[0]) {
            //@ts-ignore
            editorElement.__storeInstance = editorElement.children[0].__storeInstance;
          }
        }
      }}
      isSendLoading={blinko.upsertNote.loading.value}
      bottomSlot={
        isCreateMode ? <div className='text-xs text-ignore ml-2'>{t('drop-files')}</div> :
          editNote?.createdAt ? <div className='text-xs text-desc'>{dayjs(editNote.createdAt).format("YYYY-MM-DD HH:mm:ss")}</div> : undefined
      }
      onSend={async ({ content, files, references, noteType, metadata }) => {
        // Mobile keyboards can still be composing when Send is tapped. The input callback
        // may lag behind the editor snapshot, so persist that snapshot before saving.
        const id = editNote?.id
        if (!isCreateMode && id == null) throw new Error(t('note-not-found'))
        store.noteContent = content
        const current = getWriter()
        current.stage(withKnownLinks({
          type: noteType, references, content, metadata,
          attachments: files.map(i => ({ name: i.name, path: i.uploadPath, size: i.size, type: i.type }))
        }), true)
        if (!await current.flush()) throw new Error(t('operation-failed'))
        if (writer.current !== current || store.noteContent !== content) return false
        current.finish()
        writer.current = null
        if (isCreateMode) {
          blinko.createAttachmentsStorage.clear()
          blinko.noteContent = ''
          blinko.createContentStorage.save({ content: '' })
          blinko.createContentStorage.clear()
          if (blinko.noteTypeDefault == NoteType.NOTE && searchParams.get('path') != 'notes') {
            await navigate('/?path=notes')
            blinko.forceQuery++
          }
          if (blinko.noteTypeDefault == NoteType.BLINKO && location.pathname != '/') {
            await navigate('/')
            blinko.forceQuery++
          }
          blinko.updateTicker++
        } else {
          blinko.updateTicker++
          blinko.editAttachmentsStorage.removeByFind(item => item.id === id)
          blinko.editContentStorage.removeByFind(item => item.id === id)
        }
        onSended?.()
      }} />
  </div>
})


