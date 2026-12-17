import { useState } from 'react';
import { helper } from '@/lib/helper';
import { MarkdownRender } from '@/components/Common/MarkdownRender';
import { FilesAttachmentRender } from "../Common/AttachmentRender";
import { Note } from '@shared/lib/types';
import { BlinkoStore } from '@/store/blinkoStore';
import { observer } from 'mobx-react-lite';
import { ReferencesContent } from './referencesContent';

interface NoteContentProps {
  blinkoItem: Note;
  blinko: BlinkoStore;
  isExpanded?: boolean;
  isShareMode?: boolean;
}

export const NoteContent = observer(({ blinkoItem, blinko, isExpanded, isShareMode }: NoteContentProps) => {
  const [inlineImages, setInlineImages] = useState<Set<string>>();
  const attachments = blinkoItem.attachments ?? [];
  const gallery = inlineImages?.size
    ? attachments.filter(file => !inlineImages.has(file.path) || helper.getFileType(file.type, file.name) !== 'image')
    : attachments;

  return (
    <>
      <MarkdownRender
        content={blinkoItem.content}
        onInlineImages={attachments.length ? setInlineImages : undefined}
        onChange={(newContent) => {
          if (isShareMode) return;
          blinkoItem.content = newContent
          blinko.upsertNote.call({ id: blinkoItem.id, content: newContent, refresh: false })
        }}
        isShareMode={isShareMode}
        largeSpacing={isShareMode || isExpanded}
      />
      <ReferencesContent blinkoItem={blinkoItem} className={`${isExpanded ? 'my-4' : 'my-2'}`} />
      <div className={gallery.length > 0 ? 'my-2' : ''}>
        <FilesAttachmentRender files={gallery} preview />
      </div>
    </>
  );
});