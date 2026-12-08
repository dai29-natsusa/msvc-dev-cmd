import * as core from '@actions/core'
import { setupMSVCDevCmd } from './lib.js'

try {
  const arch = core.getInput('arch')
  const sdk = core.getInput('sdk')
  const toolset = core.getInput('toolset')
  const uwp = core.getInput('uwp')
  const spectre = core.getInput('spectre')
  const vsversion = core.getInput('vsversion')

  setupMSVCDevCmd(arch, sdk, toolset, uwp, spectre, vsversion)
} catch (error) {
  const message = error instanceof Error ? error.message : String(error)
  core.setFailed(`Could not setup Developer Command Prompt: ${message}`)
}
