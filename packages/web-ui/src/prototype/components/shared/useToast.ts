import { useContext } from 'react';
import { ToastCtx } from './toast-context';

/** 用法：const toast = useToast(); toast('已收藏') */
export function useToast() {
  return useContext(ToastCtx);
}
