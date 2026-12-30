import { expect, it } from 'vitest'
import { breadcrumbs, FolderHistory } from './fileNavigation'

it('links the parts of POSIX, drive and UNC paths', () => {
  expect(breadcrumbs('/home/a b/').map(p => p.path)).toEqual(['/', '/home', '/home/a b'])
  expect(breadcrumbs('C:\\a\\b').map(p => p.path)).toEqual(['C:\\', 'C:\\a', 'C:\\a\\b'])
  expect(breadcrumbs('\\\\host\\share\\folder').map(p => p.name)).toEqual(['\\\\host\\share\\', 'folder'])
})

it('only advances history on success and drops forward paths after a new visit', () => {
  const h = new FolderHistory()
  for (const path of ['/', '/a', '/b', '/b']) h.visit(path)
  expect(h.move(-1)).toBe('/a')
  expect(h.index).toBe(2)
  h.visit('/a')
  expect(h.move(1)).toBe('/b')
  h.visit('/b')
  h.move(-1)
  h.visit('/a')
  h.visit('/c')
  expect(h.move(1)).toBeUndefined()
  expect(h.paths).toEqual(['/', '/a', '/c'])
})
