import { Fragment, useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import {
  ArrowRight,
  BarChart3,
  Box,
  Check,
  ChevronDown,
  CircleHelp,
  Clock3,
  Copyright,
  Download,
  FileText,
  Flame,
  LayoutDashboard,
  MoreHorizontal,
  Printer,
  Sparkles,
  Target,
  Trophy,
  X,
} from 'lucide-react'

type Range = 20 | 50 | 100
type Mode = '混合运算' | '加法强化' | '减法强化'
type QuestionType = 'neighbors' | 'equations' | 'patterns' | 'maximum' | 'minimum' | 'mixed'
type Question = { expression: string; answer: number; difficulty: string; section?: QuestionType; complete?: boolean; prompt?: string }
type AnswerKey = { answers: number[]; page: number; range: number; layout: 'grid' | 'sequence' }
type WorksheetSection = { type: QuestionType; title: string; questions: Question[] }
type WorksheetPage = { sections: WorksheetSection[]; questions: Question[] }
type WorksheetPageEntry = { page: WorksheetPage; pageIndex: number; worksheetNumber: number; worksheetPageNumber: number }

const QUESTIONS_PER_PAGE = 60
const QUESTIONS_PER_COLUMN = 20
const PRINT_ROWS_PER_PAGE = 20
const PRINT_ROW_HEIGHT_MM = 205 / PRINT_ROWS_PER_PAGE
const PRINT_VERTICAL_SHIFT_MM = PRINT_ROW_HEIGHT_MM
const PRINT_CONTENT_TOP_MM = 43.3 - PRINT_VERTICAL_SHIFT_MM
const PRINT_CONTENT_HEIGHT_MM = 225
const PRINT_CONTENT_ROWS_PER_PAGE = PRINT_CONTENT_HEIGHT_MM / PRINT_ROW_HEIGHT_MM
const PRINT_SECTION_TITLE_MM = 6
const PRINT_SECTION_MARGIN_MM = PRINT_ROW_HEIGHT_MM * 0.2
const PRINT_SECTION_HEADING_MM = PRINT_SECTION_TITLE_MM + PRINT_SECTION_MARGIN_MM * 2
const PRINT_SECTION_HEADING_ROWS = PRINT_SECTION_HEADING_MM / PRINT_ROW_HEIGHT_MM
const ANSWER_BLANK_TOKEN = '( )'
const PREVIEW_PAGE_WIDTH_PX = (200 * 96) / 25.4
const PREVIEW_PAGE_HEIGHT_PX = (277 * 96) / 25.4
const QUESTION_TYPES: { id: QuestionType; title: string; defaultCount: number }[] = [
  { id: 'neighbors', title: '20以内数的顺序与相邻数', defaultCount: 6 },
  { id: 'equations', title: '20以内数加、减法等式填写', defaultCount: 18 },
  { id: 'patterns', title: '20以内数列找规律', defaultCount: 9 },
  { id: 'maximum', title: '填最大数', defaultCount: 9 },
  { id: 'minimum', title: '填最小数', defaultCount: 9 },
  { id: 'mixed', title: '连加连减混合', defaultCount: 0 },
]
const SECTION_NUMERALS: Record<QuestionType, string> = {
  neighbors: '一',
  equations: '二',
  patterns: '三',
  maximum: '四',
  minimum: '五',
  mixed: '六',
}
const INITIAL_QUESTION_COUNTS = Object.fromEntries(QUESTION_TYPES.map(({ id, defaultCount }) => [id, defaultCount])) as Record<QuestionType, number>
const MAX_QUESTIONS = 600
const MAX_WORKSHEETS = 10
const MAX_QUESTION_GENERATION_ATTEMPTS = 1000

function getQuestionKey(question: Question): string {
  return `${question.prompt ?? ''}\u0000${question.expression}`
}

function getQuestionTypeTitle(type: QuestionType, range: Range): string {
  const title = QUESTION_TYPES.find((item) => item.id === type)?.title ?? ''
  return type === 'neighbors' || type === 'equations' || type === 'patterns'
    ? title.replace('20以内', `${range}以内`)
    : title
}

function getSectionTitle(type: QuestionType, range: Range): string {
  return `${SECTION_NUMERALS[type]}、${getQuestionTypeTitle(type, range)}`
}

function makeAnswerUrl(answers: number[], page: number, range: Range, layout: AnswerKey['layout'] = 'grid'): string {
  const url = new URL(window.location.href)
  url.hash = new URLSearchParams({
    answers: answers.map((answer) => answer.toString(36)).join('.'),
    page: String(page),
    range: String(range),
    layout,
  }).toString()
  return url.toString()
}

function readAnswerKey(): AnswerKey | null {
  const params = new URLSearchParams(window.location.hash.slice(1))
  const answers = params.get('answers')?.split('.').map((value) => Number.parseInt(value, 36))
  const page = Number(params.get('page'))
  const range = Number(params.get('range'))
  const layout = params.get('layout') === 'sequence' ? 'sequence' : 'grid'
  if (!answers || answers.length < 1 || answers.length > MAX_QUESTIONS || answers.some(Number.isNaN) || !Number.isInteger(page) || page < 1 || ![20, 50, 100].includes(range)) return null
  return { answers, page, range, layout }
}

function formatQuestion(question: Question): string {
  return question.complete ? question.expression : `${question.expression} =`
}

function getQuestionParts(question: Question): string[] {
  return formatQuestion(question).split(ANSWER_BLANK_TOKEN)
}

function WorksheetQuestionText({ question }: { question: Question }) {
  return <>{getQuestionParts(question).map((part, index) => <Fragment key={index}>{index > 0 && <span className="print-answer-blank">(<span aria-hidden="true" />)</span>}{part}</Fragment>)}</>
}

function AnswerQr({ url }: { url: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    if (canvasRef.current) QRCode.toCanvas(canvasRef.current, url, { errorCorrectionLevel: 'M', margin: 1, width: 170 })
  }, [url])

  return <canvas ref={canvasRef} aria-label="扫码查看本页答案" />
}

function WorksheetPageView({ page, pageIndex, range, previewScale, worksheetNumber, worksheetPageNumber, worksheetCount }: { page: WorksheetPage; pageIndex: number; range: Range; previewScale?: number; worksheetNumber: number; worksheetPageNumber: number; worksheetCount: number }) {
  const isPreview = previewScale !== undefined
  const questionsPerColumn = Math.ceil(page.questions.length / 3)
  const answerUrl = makeAnswerUrl(page.questions.map((question) => question.answer), pageIndex + 1, range, page.sections.length ? 'sequence' : 'grid')
  const sectionStartIndices: number[] = []
  let questionOffset = 0
  page.sections.forEach((section) => {
    sectionStartIndices.push(questionOffset)
    questionOffset += section.questions.length
  })

  return (
    <article className={`print-page${isPreview ? ' worksheet-preview-page' : ''}`} style={isPreview ? { transform: `scale(${previewScale})` } : undefined}>
      <div className="print-qr"><AnswerQr url={answerUrl} /><span>扫码查看答案</span></div>
      <header className="print-header">
        <h1>{page.sections.length ? `${range}以内数学练习卷` : `${range}以内的连加连减混合`}</h1>
        <p><span className="print-field">姓名<i /></span><span className="print-field">日期<i /></span><span className="print-field">用时<i /></span><span className="print-field">成绩<i /></span></p>
      </header>
      {page.sections.length ? (
        <div className="print-columns print-section-layout">
          {page.sections.map((section, sectionIndex) => (
            <section className="print-section" key={`${section.type}-${sectionIndex}`}>
              <h2>{section.title}</h2>
              <div className="print-section-questions">
                {section.questions.map((question, index) => (
                  <div key={`${question.expression}-${index}`}>
                    <small>{sectionStartIndices[sectionIndex] + index + 1}.</small>
                    <strong>{question.prompt && <span className="print-section-question-prompt">{question.prompt}</span>}<WorksheetQuestionText question={question} /></strong>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <div className="print-columns">
          {Array.from({ length: 3 }, (_, columnIndex) => (
            <div className="print-column" key={columnIndex}>
              {page.questions.slice(columnIndex * questionsPerColumn, (columnIndex + 1) * questionsPerColumn).map((question, index) => (
                <div key={`${question.expression}-${columnIndex}-${index}`}>
                  <small>{index * 3 + columnIndex + 1}.</small>
                  <strong><WorksheetQuestionText question={question} /></strong>
                  <em />
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      <footer><span>微信搜索「魔力娃口算」，在线口算学习训练，下载打印</span><strong>{worksheetCount > 1 ? `第${worksheetNumber}套 · 第${worksheetPageNumber}页` : `第${pageIndex + 1}页`}</strong></footer>
    </article>
  )
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = src
  })
}

function toBytes(dataUrl: string): Uint8Array {
  const binary = atob(dataUrl.split(',')[1])
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

function createPdf(images: Uint8Array[], width: number, height: number): Blob {
  const pageWidth = 595.28
  const pageHeight = 841.89
  const pageIds = images.map((_, index) => 3 + index * 3)
  const objects: Uint8Array[] = []
  const encoder = new TextEncoder()
  const text = (value: string) => encoder.encode(value)

  objects[1] = text('<< /Type /Catalog /Pages 2 0 R >>')
  objects[2] = text(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${images.length} >>`)

  images.forEach((image, index) => {
    const pageId = 3 + index * 3
    const contentId = pageId + 1
    const imageId = pageId + 2
    objects[pageId] = text(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>`)
    const content = `q ${pageWidth} 0 0 ${pageHeight} 0 0 cm /Im0 Do Q`
    objects[contentId] = text(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`)
    objects[imageId] = new Uint8Array([...text(`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>\nstream\n`), ...image, ...text('\nendstream')])
  })

  const chunks: Uint8Array[] = [text('%PDF-1.4\n%\xff\xff\xff\xff\n')]
  const offsets = [0]
  let byteLength = chunks[0].length
  objects.forEach((object, index) => {
    if (!object) return
    const chunk = new Uint8Array([...text(`${index} 0 obj\n`), ...object, ...text('\nendobj\n')])
    offsets[index] = byteLength
    chunks.push(chunk)
    byteLength += chunk.length
  })

  const xrefOffset = byteLength
  const xref = [`xref`, `0 ${objects.length}`, `0000000000 65535 f `]
  for (let index = 1; index < objects.length; index += 1) xref.push(`${String(offsets[index]).padStart(10, '0')} 00000 n `)
  xref.push(`trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`)
  chunks.push(text(`${xref.join('\n')}\n`))
  return new Blob(chunks as BlobPart[], { type: 'application/pdf' })
}

async function createWorksheetPdf(pageEntries: WorksheetPageEntry[], range: Range, worksheetCount: number): Promise<Blob> {
  await document.fonts.ready
  const renderScale = 2
  const pageWidth = 794
  const pageHeight = 1123
  const canvasWidth = pageWidth * renderScale
  const canvasHeight = pageHeight * renderScale
  const pixelsPerMm = 3.78
  const images = await Promise.all(pageEntries.map(async ({ page, pageIndex, worksheetNumber, worksheetPageNumber }) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvasWidth
    canvas.height = canvasHeight
    const context = canvas.getContext('2d')!
    context.scale(renderScale, renderScale)
    const answerUrl = makeAnswerUrl(page.questions.map((question) => question.answer), pageIndex + 1, range, page.sections.length ? 'sequence' : 'grid')
    const qrCanvas = document.createElement('canvas')
    await QRCode.toCanvas(qrCanvas, answerUrl, { errorCorrectionLevel: 'M', margin: 1, width: 340 })
    const qr = await loadImage(qrCanvas.toDataURL())

    context.fillStyle = '#fff'
    context.fillRect(0, 0, pageWidth, pageHeight)
    context.fillStyle = '#111'
    context.textAlign = 'center'
    context.font = '700 25px "Noto Sans SC", sans-serif'
    const verticalShift = PRINT_VERTICAL_SHIFT_MM * pixelsPerMm
    context.fillText(page.sections.length ? `${range}以内数学练习卷` : `${range}以内的连加连减混合`, pageWidth / 2, 110 - verticalShift)
    const qrLeft = (200 - 12.35 - 20 + 5) * pixelsPerMm
    context.drawImage(qr, qrLeft + pixelsPerMm, (17 - PRINT_VERTICAL_SHIFT_MM) * pixelsPerMm, 18 * pixelsPerMm, 18 * pixelsPerMm)
    context.font = '9.33px "Noto Sans SC", sans-serif'
    context.fillStyle = '#222'
    context.textAlign = 'center'
    context.fillText('扫码查看答案', qrLeft + 10 * pixelsPerMm, 145 - verticalShift)
    context.fillStyle = '#666'
    context.fillRect(qrLeft, 146 - verticalShift, 20 * pixelsPerMm, 1)
    context.font = '12px "Noto Sans SC", sans-serif'
    context.fillStyle = '#666'
    context.textAlign = 'left'
    const fieldWidth = (123.4 - 3 * 9.9) / 4
    ;['姓名', '日期', '用时', '成绩'].forEach((label, index) => {
      const x = (29.3 + 5 + index * (fieldWidth + 9.9)) * pixelsPerMm
      context.fillText(label, x, 145 - verticalShift)
      context.fillRect(x + 27, 146 - verticalShift, fieldWidth * pixelsPerMm - 27, 1)
    })

    const columnXs = [15.2, 80.2, 145.2].map((value) => (value + 5) * pixelsPerMm)
    const rowHeight = (205 * pixelsPerMm) / QUESTIONS_PER_COLUMN
    const drawQuestion = (question: Question, column: number, number: number, y: number) => {
      const questionColumns = page.sections.length
        ? [10, 71, 132].map((value) => (value + 5) * pixelsPerMm)
        : columnXs
      context.textAlign = 'right'
      context.font = '10.67px Arial, sans-serif'
      context.fillStyle = '#111'
      context.fillText(`${number}.`, questionColumns[column] + 8.3 * pixelsPerMm, y)
      context.textAlign = 'left'
      context.fillStyle = '#111'
      let questionX = questionColumns[column] + 10 * pixelsPerMm
      if (question.prompt) {
        context.font = '400 14.67px "Noto Sans SC", sans-serif'
        context.fillText(question.prompt, questionX, y)
        questionX += context.measureText(question.prompt).width
      }
      context.font = '400 16px "Century Custom", serif'
      context.fillStyle = '#111'
      const blankWidth = context.measureText('0').width * 4
      getQuestionParts(question).forEach((part, index, parts) => {
        context.fillText(part, questionX, y)
        questionX += context.measureText(part).width
        if (index < parts.length - 1) {
          context.fillText('(', questionX, y)
          questionX += context.measureText('(').width + blankWidth
          context.fillText(')', questionX, y)
          questionX += context.measureText(')').width
        }
      })
    }

    if (page.sections.length) {
      let currentY = PRINT_CONTENT_TOP_MM
      let questionNumber = 1
      page.sections.forEach((section) => {
        context.textAlign = 'left'
        context.font = '700 18.67px "Noto Sans SC", sans-serif'
        context.fillStyle = '#111'
        context.fillText(section.title, 15 * pixelsPerMm, (currentY + PRINT_SECTION_MARGIN_MM + 4.7) * pixelsPerMm)
        currentY += PRINT_SECTION_HEADING_MM
        section.questions.forEach((question, index) => {
          const column = index % 3
          const row = Math.floor(index / 3)
          drawQuestion(question, column, questionNumber, (currentY * pixelsPerMm) + (row + 0.5) * rowHeight)
          questionNumber += 1
        })
        currentY += Math.ceil(section.questions.length / 3) * (205 / QUESTIONS_PER_COLUMN)
      })
    } else {
      const questionsPerColumn = Math.ceil(page.questions.length / 3)
      page.questions.forEach((question, index) => {
        const column = Math.floor(index / questionsPerColumn)
        const row = index % questionsPerColumn
        drawQuestion(question, column, row * 3 + column + 1, PRINT_CONTENT_TOP_MM * pixelsPerMm + (row + 0.5) * rowHeight)
      })
    }

    context.textAlign = 'center'
    context.font = '9.33px "Noto Sans SC", sans-serif'
    context.fillStyle = '#777'
    const footerY = (287 - 12 + PRINT_ROW_HEIGHT_MM - PRINT_VERTICAL_SHIFT_MM) * pixelsPerMm
    context.fillText('微信搜索「魔力娃口算」，在线口算学习训练，下载打印', pageWidth / 2, footerY)
    context.textAlign = 'right'
    const pageLabel = worksheetCount > 1 ? `第${worksheetNumber}套 · 第${worksheetPageNumber}页` : `第${pageIndex + 1}页`
    context.fillText(pageLabel, 200 * pixelsPerMm, footerY)
    return toBytes(canvas.toDataURL('image/jpeg', 0.95))
  }))
  return createPdf(images, canvasWidth, canvasHeight)
}

function AnswerKeyView({ answerKey }: { answerKey: AnswerKey }) {
  const answerPageCount = Math.ceil(answerKey.answers.length / QUESTIONS_PER_PAGE)
  return <div className="answer-key-pages">{Array.from({ length: answerPageCount }, (_, answerPageIndex) => {
    const answerOffset = answerPageIndex * QUESTIONS_PER_PAGE
    const pageAnswers = answerKey.answers.slice(answerOffset, answerOffset + QUESTIONS_PER_PAGE)
    return <main className="answer-key-page" key={answerPageIndex}>
      <header><p className="eyebrow">ANSWER KEY</p><h1>{answerKey.range} 以内练习答案</h1><p>第 {answerKey.page} 页 · 共 {answerKey.answers.length} 题 · 本页第 {answerOffset + 1}-{answerOffset + pageAnswers.length} 题</p></header>
      <section className="answer-key-grid">{Array.from({ length: 3 }, (_, column) => <div key={column}>{answerKey.layout === 'sequence' ? pageAnswers.filter((_, index) => index % 3 === column).map((answer, index) => <p key={index}><span>第 {answerOffset + index * 3 + column + 1} 题</span><strong>{answer}</strong></p>) : pageAnswers.slice(column * QUESTIONS_PER_COLUMN, (column + 1) * QUESTIONS_PER_COLUMN).map((answer, index) => <p key={index}><span>第 {answerOffset + index * 3 + column + 1} 题</span><strong>{answer}</strong></p>)}</div>)}</section>
      {answerPageIndex === answerPageCount - 1 && <a href={window.location.pathname}>返回练习</a>}
    </main>
  })}</div>
}

function SmallCounter({ onClose }: { onClose: () => void }) {
  const [tens, setTens] = useState(0)
  const [ones, setOnes] = useState(0)
  const total = tens * 10 + ones

  const addBead = (place: 'tens' | 'ones') => {
    if (place === 'tens') setTens((current) => Math.min(9, current + 1))
    else setOnes((current) => Math.min(9, current + 1))
  }

  const removeOne = () => {
    if (ones > 0) setOnes((current) => current - 1)
    else if (tens > 0) setTens((current) => current - 1)
  }

  const clear = () => {
    setTens(0)
    setOnes(0)
  }

  return (
    <section className="counter-card" aria-label="小小计数器">
      <div className="counter-card-heading"><div><p className="eyebrow">PLACE VALUE</p><h3>小小计数器</h3></div><button className="counter-close" onClick={onClose}>收起</button></div>
      <p className="counter-subtitle">点一下柱子，就加一颗珠子。</p>
      <div className="counter-total"><span>这个数是</span><strong>{total}</strong></div>
      <div className="counter-board">
        {([{ key: 'tens', label: '十位', value: tens }, { key: 'ones', label: '个位', value: ones }] as const).map(({ key, label, value }) => (
          <div className={`counter-place counter-${key}`} key={key}>
            <button className={`counter-rod${value === 0 ? ' empty' : ''}`} onClick={() => addBead(key)} aria-label={`${label}加一颗珠子`}>
              <span className="counter-rod-line" />
              <span className="counter-beads">{Array.from({ length: value }, (_, index) => <span className="counter-bead" key={index} style={{ bottom: `${index * 24}px` }} />)}</span>
              {value === 0 && <span className="counter-hint">点我<br />加珠子</span>}
            </button>
            <strong className="counter-digit">{value}</strong>
            <span className="counter-place-name">{label}</span>
          </div>
        ))}
      </div>
      <div className="counter-controls">
        <button className="counter-button ghost" onClick={removeOne}>减一颗</button>
        <button className="counter-button" onClick={clear}>全部清零</button>
      </div>
    </section>
  )
}

function SolidShapePanel({ onClose }: { onClose: () => void }) {
  const [cubeSize, setCubeSize] = useState<2 | 3 | 4>(3)
  const [rotation, setRotation] = useState({ x: -24, y: 35 })
  const [buildMode, setBuildMode] = useState(false)
  const [filledCubes, setFilledCubes] = useState(() => new Set(Array.from({ length: 27 }, (_, index) => index.toString())))
  const dragRef = useRef<{ pointerX: number; pointerY: number; rotationX: number; rotationY: number } | null>(null)
  const dragMovedRef = useRef(false)
  const unitSize = 34
  const center = (cubeSize - 1) / 2
  const cubes = Array.from({ length: cubeSize ** 3 }, (_, index) => {
    const x = index % cubeSize
    const y = Math.floor(index / cubeSize) % cubeSize
    const z = Math.floor(index / (cubeSize * cubeSize))
    return { x, y, z, key: `${x}-${y}-${z}`, index }
  })

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId)
    dragMovedRef.current = false
    dragRef.current = { pointerX: event.clientX, pointerY: event.clientY, rotationX: rotation.x, rotationY: rotation.y }
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    event.preventDefault()
    const drag = dragRef.current
    if (Math.abs(event.clientX - drag.pointerX) > 4 || Math.abs(event.clientY - drag.pointerY) > 4) dragMovedRef.current = true
    setRotation({
      x: Math.max(-80, Math.min(80, drag.rotationX - (event.clientY - drag.pointerY) * 0.45)),
      y: drag.rotationY + (event.clientX - drag.pointerX) * 0.45,
    })
  }

  const stopDragging = () => {
    dragRef.current = null
  }

  const toggleCube = (index: number) => {
    if (!buildMode || dragMovedRef.current) return
    setFilledCubes((current) => {
      const next = new Set(current)
      if (next.has(index.toString())) next.delete(index.toString())
      else next.add(index.toString())
      return next
    })
  }

  const handleStageClick = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!buildMode || dragMovedRef.current || !(event.target instanceof HTMLElement)) return
    const cube = event.target.closest<HTMLElement>('[data-cube-index]')
    if (cube) toggleCube(Number(cube.dataset.cubeIndex))
  }

  const handleCubeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>, index: number) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      toggleCube(index)
    }
  }

  const changeCubeSize = (size: 2 | 3 | 4) => {
    setCubeSize(size)
    setFilledCubes(new Set(Array.from({ length: size ** 3 }, (_, index) => index.toString())))
  }

  return (
    <section className="solid-shape-panel" aria-label="立体图形搭建">
      <div className="section-heading solid-shape-heading">
        <div><p className="eyebrow">SOLID SHAPE LAB</p><h2>小正方体搭建大正方体</h2><p>拖动图形，观察它的 360° 立体结构。</p></div>
        <button className="text-button" onClick={onClose}><X size={15} />关闭</button>
      </div>
      <div className="solid-shape-toolbar">
        <span>选择大正方体边长</span>
        <div className="segmented solid-size-options" role="group" aria-label="大正方体边长">
          {[2, 3, 4].map((size) => <button className={cubeSize === size ? 'selected' : ''} key={size} onClick={() => changeCubeSize(size as 2 | 3 | 4)}>{size} × {size} × {size}</button>)}
        </div>
        <button className={`build-mode-button${buildMode ? ' active' : ''}`} onClick={() => setBuildMode((current) => !current)}><Box size={14} />{buildMode ? '退出自由搭建' : '进入自由搭建'}</button>
      </div>
      <div className="solid-shape-content">
        <div
          className="cube-stage"
          role="img"
          aria-label={`${cubeSize}乘${cubeSize}乘${cubeSize}的大正方体，由${cubeSize ** 3}个小正方体组成，可拖拽旋转`}
          onClick={handleStageClick}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={stopDragging}
          onPointerCancel={stopDragging}
        >
          <div className="cube-model" style={{ transform: `rotateX(${rotation.x}deg) rotateY(${rotation.y}deg)` }}>
            {cubes.map(({ x, y, z, key, index }) => {
              const filled = filledCubes.has(index.toString())
              return <div
                className={`unit-cube${filled ? '' : ' empty'}`}
                key={key}
                data-cube-index={index}
                role={buildMode ? 'button' : undefined}
                tabIndex={buildMode ? 0 : -1}
                aria-label={buildMode ? `${filled ? '移除' : '添加'}第 ${index + 1} 个小正方体` : undefined}
                onKeyDown={(event) => handleCubeKeyDown(event, index)}
                style={{ transform: `translate3d(${(x - center) * unitSize}px, ${(y - center) * unitSize}px, ${(z - center) * unitSize}px)` }}
              >
                <span className={`cube-face cube-face-front${filled ? '' : ' cube-face-empty'}`} />
                <span className={`cube-face cube-face-back${filled ? '' : ' cube-face-empty'}`} />
                <span className={`cube-face cube-face-right${filled ? '' : ' cube-face-empty'}`} />
                <span className={`cube-face cube-face-left${filled ? '' : ' cube-face-empty'}`} />
                <span className={`cube-face cube-face-top${filled ? '' : ' cube-face-empty'}`} />
                <span className={`cube-face cube-face-bottom${filled ? '' : ' cube-face-empty'}`} />
              </div>
            })}
          </div>
          <span className="cube-stage-hint">{buildMode ? '点击添加/移除 · 拖拽旋转' : '拖拽旋转'}</span>
        </div>
        <aside className="solid-shape-details">
          <p className="eyebrow">BUILDING CARD</p>
          <h3>{cubeSize} × {cubeSize} × {cubeSize}</h3>
          <p>每一层有 {cubeSize} × {cubeSize} 个位置，当前已搭建 {filledCubes.size} 个小正方体。</p>
          <div className="solid-shape-fact"><strong>{filledCubes.size}</strong><span>个小正方体</span></div>
          <div className="solid-shape-fact"><strong>{cubeSize}</strong><span>层</span></div>
          <button className="secondary-button full" onClick={() => setRotation({ x: -24, y: 35 })}>恢复视角</button>
        </aside>
      </div>
    </section>
  )
}

function makeQuestions(range: Range, mode: Mode, amount: number, seedOffset = 0, usedQuestions = new Set<string>()): Question[] {
  const items: Question[] = []

  for (let index = 0; index < amount; index += 1) {
    const pageIndex = Math.floor(index / QUESTIONS_PER_PAGE)

    let attempt = 0
    let question: Question
    do {
      if (attempt >= MAX_QUESTION_GENERATION_ATTEMPTS) {
        throw new Error('无法生成足够的不重复题目，请减少题量。')
      }
      const seed = Math.floor(Math.random() * 1_000_000_000) + index * 37 + pageIndex * 104729 + attempt * 7919 + range * 11 + mode.length * 7 + seedOffset * 104729
      const consecutiveSubtraction = mode === '减法强化' || (mode === '混合运算' && Math.random() < 0.5)

      if (consecutiveSubtraction) {
        const first = (seed % (range - 5)) + 6
        const second = ((seed * 3) % (first - 3)) + 2
        const third = ((seed * 5) % (first - second - 1)) + 2
        question = {
          expression: `${first} − ${second} − ${third}`,
          answer: first - second - third,
          difficulty: index % 4 === 0 ? '需要专注' : '基础巩固',
        }
      } else {
        const first = (seed % (range - 5)) + 2
        const second = ((seed * 3) % (range - first - 3)) + 2
        const third = ((seed * 5) % (range - first - second - 1)) + 2
        question = {
          expression: `${first} + ${second} + ${third}`,
          answer: first + second + third,
          difficulty: index % 4 === 0 ? '需要专注' : '基础巩固',
        }
      }
      attempt += 1
    } while (usedQuestions.has(getQuestionKey(question)))

    usedQuestions.add(getQuestionKey(question))
    items.push(question)
  }

  return items
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min
}

function makeSectionQuestion(type: Exclude<QuestionType, 'mixed'>, range: Range, index: number): Question {
  let expression: string
  let answer: number
  let prompt: string | undefined

  if (type === 'neighbors') {
    if (index % 2 === 0) {
      prompt = '按顺序填数：'
      const variant = randomInt(0, 3)
      if (variant === 0) {
        const number = randomInt(2, range)
        expression = `${number - 2},${ANSWER_BLANK_TOKEN},${number}`
        answer = number - 1
      } else if (variant === 1) {
        const number = randomInt(0, range - 2)
        expression = `${number},${ANSWER_BLANK_TOKEN},${number + 2}`
        answer = number + 1
      } else if (variant === 2) {
        const number = randomInt(1, range - 1)
        expression = `${number + 1},${ANSWER_BLANK_TOKEN},${number - 1}`
        answer = number
      } else {
        const number = randomInt(2, range)
        expression = `${number},${number - 1},${ANSWER_BLANK_TOKEN}`
        answer = number - 2
      }
    } else {
      const number = randomInt(1, range)
      expression = ANSWER_BLANK_TOKEN
      if (Math.random() < 0.5) {
        prompt = `比${number}小1的数是`
      } else {
        prompt = `${number}前面的一个数是`
      }
      answer = number - 1
    }
  } else if (type === 'equations') {
    if (Math.random() < 0.5) {
      const total = randomInt(4, range)
      const first = randomInt(1, total - 1)
      const second = total - first
      let right = randomInt(1, total - 1)
      answer = total - right
      while ((first === answer && second === right) || (first === right && second === answer)) {
        right = right === total - 1 ? 1 : right + 1
        answer = total - right
      }
      expression = `${first}+${second}=${ANSWER_BLANK_TOKEN}+${right}`
    } else {
      const first = randomInt(3, range - 1)
      const difference = randomInt(1, first - 1)
      const second = first - difference
      let right = randomInt(1, range - difference)
      while (right === second) right = right === range - difference ? 1 : right + 1
      expression = `${first}-${second}=${ANSWER_BLANK_TOKEN}-${right}`
      answer = difference + right
    }
  } else if (type === 'patterns') {
    const step = randomInt(1, 3) * (Math.random() < 0.5 ? -1 : 1)
    const start = step > 0 ? randomInt(0, range - 4 * step) : randomInt(4 * -step, range)
    const values = Array.from({ length: 5 }, (_, index) => start + index * step)
    expression = `${values[0]},${values[1]},${ANSWER_BLANK_TOKEN},${values[3]},${values[4]}`
    answer = values[2]
  } else if (type === 'maximum') {
    const first = randomInt(0, range - 2)
    const bound = randomInt(first + 2, range)
    expression = `${first}+${ANSWER_BLANK_TOKEN}<${bound}`
    answer = bound - first - 1
  } else if (Math.random() < 0.5) {
    const first = randomInt(3, range)
    const bound = randomInt(1, first - 1)
    expression = `${first}-${ANSWER_BLANK_TOKEN}<${bound}`
    answer = first - bound + 1
  } else {
    const first = randomInt(1, range - 2)
    const bound = randomInt(first + 2, range)
    expression = `${first}+${ANSWER_BLANK_TOKEN}>${bound}`
    answer = bound - first + 1
  }

  return { expression, answer, difficulty: '基础巩固', section: type, complete: true, prompt }
}

function makeSectionQuestions(type: Exclude<QuestionType, 'mixed'>, range: Range, amount: number, usedQuestions = new Set<string>()): Question[] {
  return Array.from({ length: amount }, (_, index) => {
    for (let attempt = 0; attempt < MAX_QUESTION_GENERATION_ATTEMPTS; attempt += 1) {
      const question = makeSectionQuestion(type, range, index)
      const key = getQuestionKey(question)
      if (!usedQuestions.has(key)) {
        usedQuestions.add(key)
        return question
      }
    }

    throw new Error('无法生成足够的不重复题目，请减少题量。')
  })
}

function paginateQuestions(questions: Question[], range: Range): WorksheetPage[] {
  const hasSections = questions.some((question) => question.section && question.section !== 'mixed')
  if (!hasSections) return [{ sections: [], questions }]

  const groups: WorksheetSection[] = []
  questions.forEach((question) => {
    const type = question.section ?? 'mixed'
    const title = getSectionTitle(type, range)
    const previous = groups[groups.length - 1]
    if (previous?.type === type) previous.questions.push(question)
    else groups.push({ type, title, questions: [question] })
  })

  return [{ sections: groups, questions }]
}

function estimatePageCount(counts: Record<QuestionType, number>): number {
  const hasCustomSections = QUESTION_TYPES.some(({ id }) => id !== 'mixed' && counts[id] > 0)
  const totalRows = QUESTION_TYPES.reduce((rows, { id }) => {
    const count = counts[id]
    return count > 0 ? rows + (hasCustomSections ? PRINT_SECTION_HEADING_ROWS : 0) + Math.ceil(count / 3) : rows
  }, 0)
  return Math.ceil(totalRows / PRINT_CONTENT_ROWS_PER_PAGE)
}

function App() {
  const [range, setRange] = useState<Range>(20)
  const [mode, setMode] = useState<Mode>('混合运算')
  const [questionCounts, setQuestionCounts] = useState<Record<QuestionType, number>>(INITIAL_QUESTION_COUNTS)
  const [worksheetCount, setWorksheetCount] = useState(5)
  const [activeView, setActiveView] = useState('今日练习')
  const [showGenerator, setShowGenerator] = useState(false)
  const [showAnswerInfo, setShowAnswerInfo] = useState(false)
  const [showSolidShape, setShowSolidShape] = useState(false)
  const [showCounter, setShowCounter] = useState(false)
  const [showOnlinePractice, setShowOnlinePractice] = useState(false)
  const [isSavingPdf, setIsSavingPdf] = useState(false)
  const [generationSeed, setGenerationSeed] = useState(0)
  const practiceRef = useRef<HTMLElement>(null)
  const previewContainerRef = useRef<HTMLDivElement>(null)
  const [previewScale, setPreviewScale] = useState(1)
  const [generatedSets, setGeneratedSets] = useState<Question[][]>(() => [makeQuestions(20, '混合运算', QUESTIONS_PER_PAGE, Date.now())])
  const [answerKey] = useState<AnswerKey | null>(() => readAnswerKey())

  const generated = generatedSets[0] ?? []
  const worksheetPages = generatedSets.map((questions) => paginateQuestions(questions, range))
  let pageIndexOffset = 0
  const pageEntries: WorksheetPageEntry[] = worksheetPages.flatMap((setPages, worksheetIndex) => {
    const entries = setPages.map((page, pageNumber) => ({
      page,
      pageIndex: pageIndexOffset + pageNumber,
      worksheetNumber: worksheetIndex + 1,
      worksheetPageNumber: pageNumber + 1,
    }))
    pageIndexOffset += setPages.length
    return entries
  })
  const pages = pageEntries.map(({ page }) => page)
  const totalPages = pageEntries.length
  const totalQuestionCount = generatedSets.reduce((total, questions) => total + questions.length, 0)
  const selectedQuestionCount = Object.values(questionCounts).reduce((total, count) => total + count, 0)
  const selectedPageCount = estimatePageCount(questionCounts)
  const isCustomWorksheet = generated.some((question) => question.section && question.section !== 'mixed')

  const setQuestionCount = (type: QuestionType, count: number) => {
    const normalizedCount = Number.isFinite(count) ? Math.trunc(count) : 0
    setQuestionCounts((current) => ({ ...current, [type]: Math.max(0, Math.min(MAX_QUESTIONS, normalizedCount)) }))
  }

  const updateWorksheetCount = (count: number) => {
    const normalizedCount = Number.isFinite(count) ? Math.trunc(count) : 1
    setWorksheetCount(Math.max(1, Math.min(MAX_WORKSHEETS, normalizedCount)))
  }

  const generate = () => {
    const usedQuestions = new Set<string>()
    const worksheets = Array.from({ length: worksheetCount }, (_, worksheetIndex) => {
      const seed = generationSeed + worksheetIndex + 1
      return QUESTION_TYPES.flatMap(({ id }) => {
        const count = questionCounts[id]
        if (count === 0) return []
        if (id === 'mixed') return makeQuestions(range, mode, count, seed, usedQuestions).map((question) => ({ ...question, section: id }))
        return makeSectionQuestions(id, range, count, usedQuestions)
      })
    })
    setGenerationSeed(generationSeed + worksheetCount)
    setGeneratedSets(worksheets)
    setShowGenerator(false)
    setShowOnlinePractice(true)
    setActiveView('今日练习')
  }

  const viewPractice = () => setShowOnlinePractice(true)

  useEffect(() => {
    if (showOnlinePractice) practiceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [showOnlinePractice, generated])

  useEffect(() => {
    if (!showOnlinePractice) return
    const updatePreviewScale = () => {
      const container = previewContainerRef.current
      const containerWidth = container?.clientWidth ?? PREVIEW_PAGE_WIDTH_PX
      const pageWidth = container?.querySelector<HTMLElement>('.worksheet-preview-page')?.offsetWidth ?? PREVIEW_PAGE_WIDTH_PX
      setPreviewScale(Math.min(1, containerWidth / pageWidth))
    }
    updatePreviewScale()
    window.addEventListener('resize', updatePreviewScale)
    return () => window.removeEventListener('resize', updatePreviewScale)
  }, [showOnlinePractice])

  const savePdf = async () => {
    setIsSavingPdf(true)
    try {
      const blob = await createWorksheetPdf(pageEntries, range, generatedSets.length)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `小算研习所-${range}以内-${new Date().toISOString().slice(0, 10)}.pdf`
      link.click()
      URL.revokeObjectURL(url)
    } finally {
      setIsSavingPdf(false)
    }
  }

  if (answerKey) return <AnswerKeyView answerKey={answerKey} />

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-mark"><span>算</span><div><strong>小算研习所</strong><small>DAILY MATH LAB</small></div></div>
        <div className="profile-card"><div className="avatar">小</div><div><strong>小朋友</strong><span>一年级 · 连续 6 天</span></div><MoreHorizontal size={18} /></div>
        <nav className="main-nav" aria-label="主导航">
          <button className={activeView === '今日练习' ? 'active' : ''} onClick={() => setActiveView('今日练习')}><LayoutDashboard size={18} />今日练习</button>
          <button className={activeView === '错题本' ? 'active' : ''} onClick={() => setActiveView('错题本')}><FileText size={18} />错题本<span className="nav-badge">12</span></button>
          <button className={activeView === '学习报告' ? 'active' : ''} onClick={() => setActiveView('学习报告')}><BarChart3 size={18} />学习报告</button>
        </nav>
        <div className="sidebar-bottom"><div className="streak"><Flame size={18} /><div><strong>6 天</strong><span>本周连续练习</span></div></div><button className="help-button"><CircleHelp size={18} />使用帮助</button></div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div><p className="eyebrow">DAILY MATH LAB</p><h1>{activeView === '今日练习' ? '今天也来算一算。' : activeView}</h1></div>
          <div className="top-actions"><button className="icon-button" title="查看成就"><Trophy size={19} /></button><button className="primary-button compact export-button" title={`导出 ${totalPages} 页 PDF`} onClick={() => window.print()}><Printer size={16} />导出 PDF</button></div>
        </header>

        {activeView === '今日练习' && <>
          <section className="hero-grid">
            <article className="focus-card"><div className="card-kicker"><span className="status-dot" />今日练习</div><h2>{isCustomWorksheet ? `${range} 以内自选题型` : `${range} 以内${mode}`}</h2><p>每套 {generated.length} 题，共 {generatedSets.length} 套、{totalQuestionCount} 题，排版为 {totalPages} 页。</p><div className="progress-line"><span style={{ width: '100%' }} /></div><div className="card-footer"><span>已生成 {generatedSets.length} 套试卷</span><button onClick={viewPractice}>在线查看题目 <ArrowRight size={15} /></button></div></article>
            <article className="score-card"><div className="score-top"><div><span className="muted-label">本次试卷</span><strong>{generatedSets.length}<small>套</small></strong></div><div className="score-ring"><Target size={20} /></div></div><div className="mini-stats"><span><Clock3 size={14} />共 {totalPages} 页</span><span><Check size={14} />每套 {generated.length} 题</span></div></article>
          </section>

          <div className="quick-actions-layout">
            <section className="quick-actions-column">
              <section className="section-heading"><div><p className="eyebrow">QUICK ACTIONS</p><h2>想做什么？</h2></div><button className="text-button" onClick={() => setShowGenerator(true)}>更多设置 <ArrowRight size={15} /></button></section>
              <div className="action-grid">
                <button className="action-card mint" onClick={() => setShowGenerator(true)}><div className="action-icon"><Sparkles size={22} /></div><div><strong>自动出题</strong><span>选择题型和数量组卷</span></div><ArrowRight size={18} /></button>
                <button className="action-card peach" onClick={() => setShowAnswerInfo(true)}><div className="action-icon"><Check size={22} /></div><div><strong>扫码看答案</strong><span>微信或支付宝扫描试卷右上角二维码</span></div><ArrowRight size={18} /></button>
                <button className="action-card blue" onClick={savePdf} disabled={isSavingPdf}><div className="action-icon"><Download size={22} /></div><div><strong>{isSavingPdf ? '正在保存' : '保存 PDF'}</strong><span>直接另存为 PDF 文件</span></div><ArrowRight size={18} /></button>
              </div>
            </section>
            <section className="assistant-column">
              <section className="section-heading assistant-heading"><div><p className="eyebrow">MATH ASSISTANT</p><h2>数学小助手</h2></div></section>
              <div className="action-grid assistant-tools-grid">
                {!showSolidShape && <button className="assistant-card" onClick={() => setShowSolidShape(true)}><div className="action-icon"><Box size={22} /></div><div><strong>立体图形</strong><span>搭建大正方体并拖拽旋转</span></div><ArrowRight size={18} /></button>}
                {!showCounter && <button className="assistant-card counter-launch" onClick={() => setShowCounter(true)}><div className="action-icon"><Target size={22} /></div><div><strong>小小计数器</strong><span>练习十位和个位，点珠子数一数</span></div><ArrowRight size={18} /></button>}
              </div>
              {showSolidShape && <SolidShapePanel onClose={() => setShowSolidShape(false)} />}
              {showCounter && <SmallCounter onClose={() => setShowCounter(false)} />}
            </section>
          </div>
          {showOnlinePractice && <section ref={practiceRef} className="online-practice" aria-label="在线题目">
            <div className="section-heading"><div><p className="eyebrow">ONLINE PRACTICE</p><h2>在线查看题目</h2></div><span className="practice-meta">{generatedSets.length} 套 · 共 {totalQuestionCount} 题</span></div>
            <div className="worksheet-preview-list" ref={previewContainerRef}>{pageEntries.map(({ page, pageIndex, worksheetNumber, worksheetPageNumber }) => <div className="worksheet-preview-viewport" key={pageIndex} style={{ height: `${PREVIEW_PAGE_HEIGHT_PX * previewScale}px` }}><WorksheetPageView page={page} pageIndex={pageIndex} range={range} previewScale={previewScale} worksheetNumber={worksheetNumber} worksheetPageNumber={worksheetPageNumber} worksheetCount={generatedSets.length} /></div>)}</div>
          </section>}

        </>}

        {activeView === '错题本' && <section className="empty-view"><div className="empty-icon"><FileText size={30} /></div><p className="eyebrow">MISTAKE NOTEBOOK</p><h2>把错题变成下一次的得分点。</h2><p>完成几组练习后，这里会收集需要再练习的题目。</p></section>}
        {activeView === '学习报告' && <section className="empty-view"><div className="empty-icon"><BarChart3 size={30} /></div><p className="eyebrow">WEEKLY REPORT</p><h2>这周的计算状态</h2><p>稳定练习比一次做很多题更重要。</p></section>}
        <footer className="site-footer"><Copyright size={14} /><span>2026 小算研习所 · 保留所有权利</span></footer>
      </main>

      <section className="print-pages" aria-label="打印练习纸">
        {pageEntries.map(({ page, pageIndex, worksheetNumber, worksheetPageNumber }) => <WorksheetPageView page={page} pageIndex={pageIndex} range={range} worksheetNumber={worksheetNumber} worksheetPageNumber={worksheetPageNumber} worksheetCount={generatedSets.length} key={pageIndex} />)}
      </section>

      {showGenerator && (
        <div className="modal-backdrop" onClick={() => setShowGenerator(false)}>
          <section className="modal generator-modal" onClick={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowGenerator(false)}><X size={19} /></button>
            <p className="eyebrow">MAKE A NEW SET</p>
            <h2>选择题型，组合试卷</h2>
            <p className="modal-intro">勾选题型并设置题量；调整页边距，让每套试卷完整排在一页内。</p>
            <label>每次生成套数<div className="select-field"><input type="number" min="1" max={MAX_WORKSHEETS} step="1" value={worksheetCount} aria-label="每次生成套数" onChange={(event) => updateWorksheetCount(Number(event.target.value))} /></div></label>
            <label>数字范围<div className="segmented">{([20, 50, 100] as Range[]).map((item) => <button className={range === item ? 'selected' : ''} key={item} onClick={() => setRange(item)}>{item} 以内</button>)}</div></label>
            <div className="question-type-list" role="group" aria-label="题型和数量">
              {QUESTION_TYPES.map(({ id, defaultCount }) => {
                const title = getQuestionTypeTitle(id, range)
                return <div className="question-type-row" key={id}><label><input type="checkbox" checked={questionCounts[id] > 0} onChange={(event) => setQuestionCount(id, event.target.checked ? (questionCounts[id] || defaultCount || 10) : 0)} /><span>{title}</span></label><input type="number" min="0" max={MAX_QUESTIONS} step="1" value={questionCounts[id]} aria-label={`${title}题量`} onChange={(event) => setQuestionCount(id, event.target.value === '' ? 0 : Number(event.target.value))} /><span>题</span></div>
              })}
            </div>
            {questionCounts.mixed > 0 && <label>连加连减模式<div className="select-field"><select value={mode} onChange={(event) => setMode(event.target.value as Mode)}><option>混合运算</option><option>加法强化</option><option>减法强化</option></select><ChevronDown size={16} /></div></label>}
            <p className={`selected-question-count${selectedQuestionCount === 0 || selectedQuestionCount > MAX_QUESTIONS || selectedPageCount > 1 ? ' invalid' : ''}`}>{selectedQuestionCount === 0 ? '请至少选择一种题型并设置题量。' : selectedQuestionCount > MAX_QUESTIONS ? `每套总题量不能超过 ${MAX_QUESTIONS} 题。` : selectedPageCount > 1 ? `当前题量无法完整排在一页内（预计每套 ${selectedPageCount} 页），请减少题量。` : `${worksheetCount} 套 × 每套 ${selectedQuestionCount} 题，共 ${selectedQuestionCount * worksheetCount} 题，预计 ${selectedPageCount * worksheetCount} 页。`}</p>
            <button className="primary-button full" disabled={selectedQuestionCount === 0 || selectedQuestionCount > MAX_QUESTIONS || selectedPageCount > 1} onClick={generate}><Sparkles size={17} />生成并开始</button>
          </section>
        </div>
      )}
      {showAnswerInfo && <div className="modal-backdrop" onClick={() => setShowAnswerInfo(false)}><section className="modal answer-info-modal" onClick={(event) => event.stopPropagation()}><button className="modal-close" onClick={() => setShowAnswerInfo(false)}><X size={19} /></button><p className="eyebrow">ANSWER GUIDE</p><h2>扫码查看答案</h2><p className="modal-intro">打印或保存练习纸后，请使用微信或支付宝扫描试卷右上角的二维码。打开答案页后，可以对照题目自主批改。</p><button className="primary-button full" onClick={() => setShowAnswerInfo(false)}>知道了</button></section></div>}
    </div>
  )
}

export default App