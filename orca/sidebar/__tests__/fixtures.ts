import en from '../../../package.nls.json';
import ko from '../../../package.nls.ko.json';
import zh from '../../../package.nls.zh-cn.json';
import pkg from '../../../package.json';
import { sidebarMenus } from '../../menus.mjs';
import type { SidebarRow } from '../../worker/protocol';

export const menus = sidebarMenus(pkg, { en, ko, zh });

export const row = (id: string, more: Partial<SidebarRow> = {}): SidebarRow => ({ id, depth: 0, label: id.split(':').at(-1)!, hasCommand: true, ...more });
