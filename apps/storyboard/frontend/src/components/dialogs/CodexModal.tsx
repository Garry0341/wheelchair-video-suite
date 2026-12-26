import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';

interface CodexModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

/**
 * 类 Codex Settings 居中宽敞悬浮大窗（720px、20px 大圆角、纯白底 + 柔和毛玻璃背景遮罩）
 */
export const CodexModal: React.FC<CodexModalProps> = ({
  open,
  onOpenChange,
  title,
  subtitle,
  icon,
  children,
  footer,
}) => {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          className="fixed inset-0 z-50 backdrop-blur-sm transition-opacity"
          style={{ backgroundColor: 'rgba(15, 23, 42, 0.28)' }}
        />
        <Dialog.Content
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed left-1/2 top-1/2 z-50 w-[720px] max-w-[92vw] max-h-[86vh] -translate-x-1/2 -translate-y-1/2 rounded-[20px] border flex flex-col overflow-hidden"
          style={{
            backgroundColor: 'var(--bg-panel-elevated)',
            borderColor: 'var(--border-subtle)',
            boxShadow: 'var(--shadow-modal)',
            color: 'var(--text-primary)',
          }}
        >
          {/* 顶部标题栏 */}
          <div
            className="px-7 py-5 border-b flex items-start justify-between gap-4 shrink-0"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex items-start gap-3">
              {icon && (
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                  style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
                >
                  {icon}
                </div>
              )}
              <div>
                <Dialog.Title className="text-base font-semibold tracking-tight">{title}</Dialog.Title>
                {subtitle && (
                  <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {subtitle}
                  </p>
                )}
              </div>
            </div>
            <Dialog.Close asChild>
              <button className="vts-icon-btn" title="关闭">
                <X className="w-4 h-4" />
              </button>
            </Dialog.Close>
          </div>

          {/* 宽敞表单主体 */}
          <div className="flex-1 overflow-y-auto px-7 py-6 space-y-6">{children}</div>

          {/* 底部操作栏 */}
          {footer && (
            <div
              className="px-7 py-4 border-t flex items-center justify-end gap-2.5 shrink-0"
              style={{
                borderColor: 'var(--border-subtle)',
                backgroundColor: 'var(--bg-panel)',
              }}
            >
              {footer}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
