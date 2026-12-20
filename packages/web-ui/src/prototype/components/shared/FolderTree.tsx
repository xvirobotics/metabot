import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Folder, FolderOpen } from 'lucide-react';
import { useNavigate } from 'react-router';
import { cn } from '@/lib/utils';
import { formatDisplayName } from '@/lib/display-name';
import type { FolderNode } from '@/data/mock';

/**
 * FolderTree — Notion / VS Code 风格极简目录树
 * 瞬时展开（无动画延迟），轻量 hover 与柔和高亮选中态。
 */
function TreeNode({
  node,
  depth,
  selectedPath,
  onSelect,
}: {
  node: FolderNode;
  depth: number;
  selectedPath?: string;
  onSelect?: (node: FolderNode) => void;
}) {
  const selectedBranch = selectedPath === node.path || selectedPath?.startsWith(`${node.path}/`) === true;
  const [open, setOpen] = useState(selectedBranch);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const navigate = useNavigate();
  const hasChildren = !!node.children?.length;
  const selected = selectedPath === node.path;

  useEffect(() => {
    if (selectedBranch) setOpen(true);
  }, [selectedBranch]);

  useEffect(() => {
    if (selected && btnRef.current) {
      btnRef.current.scrollIntoView?.({ block: 'nearest' });
    }
  }, [selected]);

  const handleClick = () => {
    if (hasChildren) setOpen((o) => !o);
    if (onSelect) onSelect(node);
    else navigate(`/memory${node.path}`);
  };

  return (
    <div>
      <button
        ref={btnRef}
        type="button"
        aria-current={selected ? 'true' : undefined}
        onClick={handleClick}
        className={cn(
          'relative flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left transition-colors duration-150',
          selected
            ? 'bg-accent-soft font-medium text-1'
            : 'text-2 hover:bg-[var(--bg-2)] hover:text-1',
        )}
        style={{ paddingLeft: depth * 12 + 6 }}
      >
        {hasChildren ? (
          <span
            className={cn(
              'flex h-3.5 w-3.5 shrink-0 items-center justify-center text-3 transition-transform duration-150',
              open && 'rotate-90',
            )}
          >
            <ChevronRight size={11} />
          </span>
        ) : (
          <span className="w-3.5 shrink-0" />
        )}
        {hasChildren && open ? (
          <FolderOpen size={13} className={cn('shrink-0', selected ? 'text-accent' : 'text-3')} />
        ) : (
          <Folder size={13} className={cn('shrink-0', selected ? 'text-accent' : 'text-3')} />
        )}
        <span className="truncate text-[12.5px]" title={node.path}>
          {depth === 0
            ? node.name.includes('@')
              ? formatDisplayName(node.name, node.name)
              : node.name
            : `${node.name}/`}
        </span>
        <span className="ml-auto font-mono text-[11px] text-3 opacity-75">{node.count}</span>
      </button>
      {hasChildren && open && (
        <div className="mt-0.5">
          {node.children!.map((child) => (
            <TreeNode key={child.path} node={child} depth={depth + 1} selectedPath={selectedPath} onSelect={onSelect} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function FolderTree({
  nodes,
  selectedPath,
  onSelect,
  className,
}: {
  nodes: FolderNode[];
  selectedPath?: string;
  onSelect?: (node: FolderNode) => void;
  className?: string;
}) {
  const visibleNodes = nodes.filter(
    (n) => n.count > 0 || selectedPath === n.path || selectedPath?.startsWith(`${n.path}/`),
  );
  return (
    <div className={cn('flex flex-col gap-0.5', className)}>
      {visibleNodes.map((n) => (
        <TreeNode key={n.path} node={n} depth={0} selectedPath={selectedPath} onSelect={onSelect} />
      ))}
    </div>
  );
}
