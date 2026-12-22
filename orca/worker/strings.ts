// The Orca plugin's own strings, for its worker and its graph tab. Strings
// the shared code shows come from l10n/ and webview-ui/src/lib/i18n/.

const en = {
  notSupportedYet: 'This is not available in Orca yet.',
  notARepository: 'This workspace is not a Git repository.',
  connectionLost: 'The connection to the server was lost, so the result is unknown. Refresh to see the current state before you try again.',
  notConnected: 'Could not connect to the server.',
  sshNotSupportedYet: 'SSH workspaces are not supported yet.',
  noWorkspace: 'Open a workspace first.',
  unknownRepository: 'This repository is not an open workspace in Orca.',
  reopenHere: 'Open here',
  connectionFailed: 'Could not connect to Git Graph+.',
  actionInterrupted: 'The connection was lost before the result arrived. Check the graph before trying again.',
  actionNotRun: 'The connection was lost, so the action was not run. Try again.',
  viewFileIsLink: 'This repository has a symbolic link where Git Graph+ keeps its view file, so the graph cannot be opened.',
  settingsLocation: 'The settings are in Orca\'s Settings, under Plugins > Git Graph Plus.',
  invalidSetting: 'The "{0}" setting is not JSON of the expected form, so its default is used.',
  invalidSettingEntry: 'The "{0}" setting has an entry that can\'t be used and is skipped: {1}',
  copy: 'Copy',
  open: 'Open',
  save: 'Save',
  cancel: 'Cancel',
  close: 'Close',
  readyToCopy: 'Ready to copy.',
  readyToSave: '{0} is ready to save.',
  notCopied: 'Nothing was copied.',
  tryAgain: 'Try Again',
  sidebarItemGone: 'This item is no longer there.',
  sidebarNotRead: 'Nothing was run: the current list could not be read from Git.',
  copyPath: 'Copy Path',
  fileOutsideWorkspace: 'This file is not in a workspace open in Orca: {0}',
  worktreeNotOpen: 'This worktree is not a workspace in Orca. Add it there to open it: {0}',
  fileTooLarge: '{0} is over the 64 MB Orca can save.',
  gitNotFound: 'Git was not found. Install Git, then restart Orca.',
};

export type StringKey = keyof typeof en;

export const STRINGS: Record<'en' | 'ko' | 'zh', Record<StringKey, string>> = {
  en,
  ko: {
    notSupportedYet: 'Orca에서는 아직 사용할 수 없는 기능입니다.',
    notARepository: '이 작업 공간은 Git 레포지토리가 아닙니다.',
    connectionLost: '서버와의 연결이 끊겨 결과를 알 수 없습니다. 다시 시도하기 전에 새로 고쳐 현재 상태를 확인하세요.',
    notConnected: '서버에 연결하지 못했습니다.',
    sshNotSupportedYet: 'SSH 작업 공간은 아직 지원하지 않습니다.',
    noWorkspace: '먼저 작업 공간을 여세요.',
    unknownRepository: 'Orca에 열려 있는 작업 공간의 레포지토리가 아닙니다.',
    reopenHere: '여기에서 열기',
    connectionFailed: 'Git Graph+에 연결하지 못했습니다.',
    actionInterrupted: '결과를 받기 전에 연결이 끊겼습니다. 다시 시도하기 전에 그래프를 확인하세요.',
    actionNotRun: '연결이 끊겨 작업을 실행하지 않았습니다. 다시 시도하세요.',
    viewFileIsLink: 'Git Graph+가 뷰 파일을 두는 위치에 심볼릭 링크가 있어 그래프를 열 수 없습니다.',
    settingsLocation: '설정은 Orca 설정의 플러그인 > Git Graph Plus에 있습니다.',
    invalidSetting: '"{0}" 설정이 올바른 형식의 JSON이 아니어서 기본값을 사용합니다.',
    invalidSettingEntry: '"{0}" 설정에 사용할 수 없는 항목이 있어 건너뜁니다: {1}',
    copy: '복사',
    open: '열기',
    save: '저장',
    cancel: '취소',
    close: '닫기',
    readyToCopy: '복사할 준비가 되었습니다.',
    readyToSave: '{0} 파일을 저장할 준비가 되었습니다.',
    notCopied: '복사하지 않았습니다.',
    tryAgain: '다시 시도',
    sidebarItemGone: '이 항목은 더 이상 없습니다.',
    sidebarNotRead: 'Git에서 현재 목록을 읽지 못해 실행하지 않았습니다.',
    copyPath: '경로 복사',
    fileOutsideWorkspace: 'Orca에 열려 있는 작업 공간의 파일이 아닙니다: {0}',
    worktreeNotOpen: 'Orca의 작업 공간이 아닌 worktree입니다. 열려면 Orca에 추가하세요: {0}',
    fileTooLarge: '{0} 파일이 Orca에서 저장할 수 있는 64MB를 넘습니다.',
    gitNotFound: 'Git을 찾을 수 없습니다. Git을 설치한 뒤 Orca를 다시 시작하세요.',
  },
  zh: {
    notSupportedYet: '此功能在 Orca 中尚不可用。',
    notARepository: '此工作区不是 Git 仓库。',
    connectionLost: '与服务器的连接已断开，结果未知。请先刷新查看当前状态，然后再重试。',
    notConnected: '无法连接到服务器。',
    sshNotSupportedYet: '尚不支持 SSH 工作区。',
    noWorkspace: '请先打开一个工作区。',
    unknownRepository: '此仓库不是 Orca 中已打开的工作区。',
    reopenHere: '在此处打开',
    connectionFailed: '无法连接到 Git Graph+。',
    actionInterrupted: '在收到结果之前连接已断开。重试前请先查看提交图。',
    actionNotRun: '连接已断开，操作未执行。请重试。',
    viewFileIsLink: 'Git Graph+ 存放视图文件的位置是一个符号链接，无法打开提交图。',
    settingsLocation: '设置位于 Orca 设置的“插件 > Git Graph Plus”中。',
    invalidSetting: '“{0}”设置不是符合要求格式的 JSON，因此使用默认值。',
    invalidSettingEntry: '“{0}”设置中有无法使用的条目，已跳过：{1}',
    copy: '复制',
    open: '打开',
    save: '保存',
    cancel: '取消',
    close: '关闭',
    readyToCopy: '已准备好复制。',
    readyToSave: '{0} 已准备好保存。',
    notCopied: '未复制任何内容。',
    tryAgain: '重试',
    sidebarItemGone: '此项目已不存在。',
    sidebarNotRead: '无法从 Git 读取当前列表，因此未执行任何操作。',
    copyPath: '复制路径',
    fileOutsideWorkspace: '此文件不在 Orca 已打开的工作区中：{0}',
    worktreeNotOpen: '此 worktree 不是 Orca 中的工作区。请先在 Orca 中添加再打开：{0}',
    fileTooLarge: '{0} 超过了 Orca 可保存的 64 MB。',
    gitNotFound: '未找到 Git。请安装 Git，然后重启 Orca。',
  },
};

/** The language the plugin has strings in for a locale such as `ko`, `ko-KR` or `zh-cn`. */
export function languageOf(locale: string): 'en' | 'ko' | 'zh' {
  const lang = locale.toLowerCase().split(/[-_]/)[0];
  return lang === 'ko' || lang === 'zh' ? lang : 'en';
}

/** The plugin string `key` for a locale, with `args` for its `{0}`, `{1}`. */
export function text(key: StringKey, locale: string, ...args: string[]): string {
  return STRINGS[languageOf(locale)][key].replace(/\{(\d)\}/g, (_, index: string) => args[Number(index)] ?? '');
}
