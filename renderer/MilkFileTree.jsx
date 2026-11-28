import React, {useState} from 'react';
import FileTree from './FileTree';
import {useLocale} from './i18n';

export default function MilkFileTree({ project, style, showHeader, appearance }) {
  const {t} = useLocale();
  const [expanded,setExpanded] = useState({});
  const [selected,setSelected] = useState(null);
  return <section style={style} aria-label={t('milk.fileTree')}>
    {showHeader && <h3 className="px-2 py-1 font-semibold">{t('milk.fileTree')}</h3>}
    {project ? project.items.map(item => <FileTree key={item.path} item={item}
      projectId={project.projectId} refreshKey={project.refreshKey} appearance={appearance}
      selectedPath={selected?.path} onSelectItem={setSelected} onOpenFile={project.openFile}
      expandedFolders={expanded} onToggleFolder={path => setExpanded(prev => ({...prev,[path]:!prev[path]}))} />)
      : <p className="px-2 text-xs">{t('milk.openProject')}</p>}
  </section>;
}
