export const milkBlocks = Object.freeze({
  Section:'section', Article:'article', Header:'header', Footer:'footer', Navigation:'nav', Aside:'aside',
  Form:'form', Fieldset:'fieldset', Figure:'figure', Quote:'blockquote',
  OrderedList:'ol', UnorderedList:'ul', ListItem:'li', DefinitionList:'dl',
  Table:'table', TableHead:'thead', TableBody:'tbody', TableFoot:'tfoot', TableRow:'tr',
  HeaderCell:'th', Cell:'td', Disclosure:'details', Dialog:'dialog', Popover:'div',
  Tabs:'div', Tab:'div', Notice:'aside', EmptyState:'section',
});
export const milkText = Object.freeze({
  Paragraph:'p', Label:'span', Strong:'strong', Emphasis:'em', Keyboard:'kbd', Mark:'mark',
  Legend:'legend', FigureCaption:'figcaption', TableCaption:'caption', Summary:'summary',
  Term:'dt', Definition:'dd', Output:'output', Link:'button',
});
export const milkInputTypes = Object.freeze({
  Slider:'range', ColorPicker:'color', DatePicker:'date', TimePicker:'time',
  DateTimePicker:'datetime-local', MonthPicker:'month', WeekPicker:'week',
  SearchField:'search', EmailField:'email', PasswordField:'password', URLField:'url', PhoneField:'tel',
});
export const milkLeaf = new Set(['SiteBuilder','RangeSlider','MediaPreview','Icon','Avatar','CodeEditor','ComboBox','KeyBindingField','Stat','Timecode','Meter','Image','Audio','Video','RadioGroup','Rectangle','Circle','Line','Path']);
export const milkDataUrl = /^data:(?:image\/(?:png|jpeg|gif|webp|avif)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+);base64,[a-zA-Z0-9+/=]+$/i;

export const milkAliases = Object.freeze({
  View:'MiraView', EditorView:'MiraView', VStack:'Stack', HStack:'Row', Toolbar:'Row',
  TabBar:'Tabs', Accordion:'Disclosure', CodeBlock:'CodeView',
  ProgressBar:'Progress', MetricCard:'Stat', VideoPlayer:'Video', AudioPlayer:'Audio',
  NodeConnection:'Connection', SVG:'Drawing',
  DesignCanvas:'Canvas', Viewport2D:'Canvas', Banner:'Notice', Alert:'Notice',
  Modal:'Dialog', ChatInput:'TextArea', PromptEditor:'TextArea',
  Stepper:'NumberField', FontPicker:'Select', SegmentedControl:'RadioGroup',
  AIModelPicker:'Select', TextEditor:'TextArea', MarkdownEditor:'TextArea',
  Markdown:'MarkdownPreview', FileTree:'NativeFileTree', Console:'NativeConsole',
  Menu:'Disclosure', DropdownMenu:'Disclosure', MenuItem:'Button',
  ColorPalette:'RadioGroup', NodeGroup:'Group',
});
export const milkExtraBlocks = Object.freeze({
  ZStack:'div', Flex:'div', SplitView:'div', ResizablePanel:'section', ScrollView:'div',
  Group:'section', Overlay:'div', FloatingPanel:'aside', Dock:'aside', Sidebar:'aside',
  Breadcrumb:'nav', StatusBar:'footer', ActivityBar:'nav', PropertyList:'dl',
  KeyValueView:'dl', ChatView:'section', ChatMessage:'article', ConversationList:'ul',
  AgentTaskList:'ul', ToolCallView:'details', LayerPanel:'aside', MediaBrowser:'section',
  TreeView:'div', TreeItem:'details', Tooltip:'span', Toast:'aside', Notification:'aside',
  Sheet:'dialog', ConfirmDialog:'dialog',
  ExportPanel:'section', EffectPanel:'section', Drawer:'aside', Slot:'section',
  TransportControls:'div', NodeInspector:'section', DataGrid:'table', KanbanBoard:'div',
});
export const milkDataTags = new Set([
  'LineChart','BarChart','PieChart','AreaChart','ScatterChart','Heatmap','Histogram',
  'Gauge','Waveform','AudioMeter','JSONViewer','DiffView','ProgressRing',
  'NetworkGraph','GraphView','FlowChart','MarkdownPreview','VirtualList',
]);
