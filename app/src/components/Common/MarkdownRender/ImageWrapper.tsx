import { Image } from '@heroui/react';
import { PhotoProvider, PhotoView } from 'react-photo-view';
import { getBlinkoEndpoint, getBlinkoFileUrl } from '@/lib/blinkoEndpoint';
import { isBlinkoUrl } from '@/lib/fileUrl';
import { RootStore } from '@/store';
import { UserStore } from '@/store/user';

interface ImageWrapperProps {
  src?: string;
  width?: number | string;
  height?: number | string;
  alt?: string;
}

function inlineAttachmentPath(src: string) {
  const endpoint = getBlinkoEndpoint('/');
  if (!isBlinkoUrl(src, endpoint)) return;
  const { pathname } = new URL(src, endpoint);
  if (!/^\/api\/(?:s3)?file\//.test(pathname)) return;
  try {
    // Both file routes decode once before matching the stored attachment path.
    return decodeURIComponent(pathname);
  } catch (error) {
    if (!(error instanceof URIError)) throw error;
    return undefined;
  }
}

export const ImageWrapper = ({ src = '', width, height, alt }: ImageWrapperProps) => {
  const props = { width, height, alt }
  if (!src) return null;
  const imageUrl = getBlinkoFileUrl(src, { token: RootStore.Get(UserStore).tokenData.value?.token });
  
  return (
    <div className='markdown-image-wrapper w-full' data-inline-src={inlineAttachmentPath(src)}>
      <PhotoProvider>
        <PhotoView src={imageUrl} >
          <Image src={imageUrl} {...props}
            classNames={{
              wrapper: '!max-w-fit !m-auto',
            }} className='w-full max-h-[200px] object-cover' />
        </PhotoView>
      </PhotoProvider>
    </div>
  );
};
