import * as core from '@actions/core'
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const PROGRAM_FILES_X86 = process.env['ProgramFiles(x86)']
const PROGRAM_FILES = [
  process.env['ProgramFiles(x86)'],
  process.env.ProgramFiles,
].filter(Boolean)

const EDITIONS = ['Enterprise', 'Professional', 'Community', 'BuildTools']
const YEARS = ['2026', '2022', '2019', '2017']

const VS_YEAR_VERSION = {
  2026: '18.0',
  2022: '17.0',
  2019: '16.0',
  2017: '15.0',
  2015: '14.0',
  2013: '12.0',
}

const PATH_LIKE_VARIABLES = new Set(['PATH', 'INCLUDE', 'LIB', 'LIBPATH'])

const ARCH_ALIASES = {
  win32: 'x86',
  win64: 'x64',
  x86_64: 'x64',
  'x86-64': 'x64',
}

export function vsversion_to_versionnumber(vsversion) {
  if (!vsversion) return vsversion
  if (Object.values(VS_YEAR_VERSION).includes(vsversion)) {
    return vsversion
  }
  return VS_YEAR_VERSION[vsversion] ?? vsversion
}

export function vsversion_to_year(vsversion) {
  if (!vsversion) return vsversion
  if (Object.hasOwn(VS_YEAR_VERSION, vsversion)) {
    return vsversion
  }
  for (const [year, ver] of Object.entries(VS_YEAR_VERSION)) {
    if (ver === vsversion) {
      return year
    }
  }
  return vsversion
}

const VSWHERE_PATH = path.join(
  PROGRAM_FILES_X86 ?? '',
  'Microsoft Visual Studio',
  'Installer',
)

export function findWithVswhere(pattern, versionPattern) {
  try {
    const installationPath = execSync(
      `vswhere -products * ${versionPattern} -prerelease -property installationPath`,
      { encoding: 'utf8' },
    ).trim()
    return installationPath ? path.join(installationPath, pattern) : null
  } catch (error) {
    core.warning(`vswhere failed: ${error}`)
  }
  return null
}

export function findVcvarsall(vsversion) {
  const vsversionNumber = vsversion_to_versionnumber(vsversion)
  const versionPattern = vsversionNumber
    ? `-version "${vsversionNumber},${vsversionNumber.split('.')[0]}.9"`
    : '-latest'

  // If vswhere is available, ask it about the location of the latest Visual Studio.
  const vswherePath = findWithVswhere(
    path.join('VC', 'Auxiliary', 'Build', 'vcvarsall.bat'),
    versionPattern,
  )
  if (vswherePath && fs.existsSync(vswherePath)) {
    core.info(`Found with vswhere: ${vswherePath}`)
    return vswherePath
  }
  core.info('Not found with vswhere')

  // If that does not work, try the standard installation locations,
  // starting with the latest and moving to the oldest.
  const years = vsversion ? [vsversion_to_year(vsversion)] : YEARS
  for (const progFiles of PROGRAM_FILES) {
    for (const ver of years) {
      for (const ed of EDITIONS) {
        const candidatePath = path.join(
          progFiles,
          'Microsoft Visual Studio',
          ver,
          ed,
          'VC',
          'Auxiliary',
          'Build',
          'vcvarsall.bat',
        )
        core.info(`Trying standard location: ${candidatePath}`)
        if (fs.existsSync(candidatePath)) {
          core.info(`Found standard location: ${candidatePath}`)
          return candidatePath
        }
      }
    }
  }
  core.info('Not found in standard locations')

  // Special case for Visual Studio 2015 (and maybe earlier), try it out too.
  if (PROGRAM_FILES_X86) {
    const vs2015Path = path.join(
      PROGRAM_FILES_X86,
      'Microsoft Visual C++ Build Tools',
      'vcbuildtools.bat',
    )
    if (fs.existsSync(vs2015Path)) {
      core.info(`Found VS 2015: ${vs2015Path}`)
      return vs2015Path
    }
    core.info(`Not found in VS 2015 location: ${vs2015Path}`)
  }

  throw new Error('Microsoft Visual Studio not found')
}

function isPathVariable(name) {
  return PATH_LIKE_VARIABLES.has(name.toUpperCase())
}

function filterPathValue(pathValue) {
  // Remove duplicates by keeping the first occurrence and preserving order.
  // This keeps path shadowing working as intended.
  return [...new Set(pathValue.split(';'))].join(';')
}

/** See https://github.com/ilammy/msvc-dev-cmd#inputs */
export function setupMSVCDevCmd(arch, sdk, toolset, uwp, spectre, vsversion) {
  if (process.platform !== 'win32') {
    core.info('This is not a Windows virtual environment, bye!')
    return
  }

  // Add standard location of "vswhere" to PATH, in case it's not there.
  process.env.PATH += path.delimiter + VSWHERE_PATH

  // Ignore case when matching architecture aliases.
  const normalizedArch = ARCH_ALIASES[arch.toLowerCase()] ?? arch

  const args = [normalizedArch]
  if (uwp === 'true') {
    args.push('uwp')
  }
  if (sdk) {
    args.push(sdk)
  }
  if (toolset) {
    args.push(`-vcvars_ver=${toolset}`)
  }
  if (spectre === 'true') {
    args.push('-vcvars_spectre_libs=spectre')
  }

  const vcvars = `"${findVcvarsall(vsversion)}" ${args.join(' ')}`
  core.debug(`vcvars command-line: ${vcvars}`)

  const cmdOutputString = execSync(`set && cls && ${vcvars} && cls && set`, {
    shell: 'cmd',
    encoding: 'utf8',
  })
  const [oldEnvironment = '', vcvarsOutput = '', newEnvironment = ''] =
    cmdOutputString.split('\f').map((part) => part.split('\r\n'))

  // Parse out errors from vcvars.bat output which don't look like environment variables.
  const errorMessages = vcvarsOutput.filter(
    (line) =>
      /^\[ERROR.*\]/.test(line) &&
      !/Error in script usage\. The correct usage is:$/.test(line),
  )
  if (errorMessages.length > 0) {
    throw new Error(`invalid parameters\r\n${errorMessages.join('\r\n')}`)
  }

  // Convert old environment lines into a Map for safe lookup (avoids prototype pollution).
  const oldEnvVars = new Map()
  for (const line of oldEnvironment) {
    const eqIndex = line.indexOf('=')
    if (eqIndex !== -1) {
      oldEnvVars.set(line.slice(0, eqIndex), line.slice(eqIndex + 1))
    }
  }

  // Export everything that changed or was newly added by vcvars.bat.
  core.startGroup('Environment variables')
  for (const line of newEnvironment) {
    const eqIndex = line.indexOf('=')
    if (eqIndex === -1) {
      continue
    }
    const name = line.slice(0, eqIndex)
    let newValue = line.slice(eqIndex + 1)
    const oldValue = oldEnvVars.get(name)

    if (newValue !== oldValue) {
      core.info(`Setting ${name}`)
      if (isPathVariable(name)) {
        newValue = filterPathValue(newValue)
      }
      core.exportVariable(name, newValue)
    }
  }
  core.endGroup()

  core.info('Configured Developer Command Prompt')
}
