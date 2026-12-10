package expo.modules.mediatools

import java.io.BufferedOutputStream
import java.io.Closeable
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStream

/**
 * A small animated GIF89a writer. Each frame gets its own 256-colour palette from a median-cut
 * quantiser over a 15-bit colour histogram (good colours, fast, and no global pass so frames
 * stream straight to disk), then the pixels are LZW-compressed.
 */
class GifEncoder(file: File, private val width: Int, private val height: Int, private val delayMs: Int) : Closeable {
  private val out: OutputStream = BufferedOutputStream(FileOutputStream(file), 1 shl 16)
  private val indices = ByteArray(width * height)
  private val histogram = IntArray(32768)
  private val lookup = ByteArray(32768)

  init {
    out.write("GIF89a".toByteArray(Charsets.US_ASCII))
    writeShort(width)
    writeShort(height)
    out.write(0x00) // no global colour table
    out.write(0) // background colour index
    out.write(0) // pixel aspect ratio
    // NETSCAPE2.0: loop forever.
    out.write(byteArrayOf(0x21, 0xFF.toByte(), 0x0B))
    out.write("NETSCAPE2.0".toByteArray(Charsets.US_ASCII))
    out.write(byteArrayOf(0x03, 0x01, 0x00, 0x00, 0x00))
  }

  /** `pixels` are ARGB, `width * height` of them. */
  fun addFrame(pixels: IntArray) {
    val palette = quantise(pixels)
    for (i in pixels.indices) {
      val p = pixels[i]
      indices[i] = lookup[((p shr 9) and 0x7C00) or ((p shr 6) and 0x03E0) or ((p shr 3) and 0x001F)]
    }

    // Graphic control extension: delay in 1/100 s, dispose = leave in place.
    out.write(byteArrayOf(0x21, 0xF9.toByte(), 0x04, 0x04))
    writeShort(Math.max(2, Math.round(delayMs / 10f)))
    out.write(0)
    out.write(0)

    // Image descriptor with a local 256-entry colour table.
    out.write(0x2C)
    writeShort(0)
    writeShort(0)
    writeShort(width)
    writeShort(height)
    out.write(0x80 or 0x07)
    out.write(palette)

    lzw(indices, 8)
  }

  override fun close() {
    out.write(0x3B)
    out.flush()
    out.close()
  }

  private fun writeShort(v: Int) {
    out.write(v and 0xFF)
    out.write((v shr 8) and 0xFF)
  }

  // ---- Median cut -----------------------------------------------------------------------

  private class Box(var lo: Int, var hi: Int, val count: Long)

  /** Returns a 768-byte RGB palette and fills `lookup` (15-bit colour → palette index). */
  private fun quantise(pixels: IntArray): ByteArray {
    java.util.Arrays.fill(histogram, 0)
    for (p in pixels) histogram[((p shr 9) and 0x7C00) or ((p shr 6) and 0x03E0) or ((p shr 3) and 0x001F)]++

    // The distinct colours, as an array we can sort in ranges.
    var n = 0
    for (c in 0 until 32768) if (histogram[c] > 0) n++
    val colours = IntArray(n)
    n = 0
    for (c in 0 until 32768) if (histogram[c] > 0) colours[n++] = c

    val boxes = ArrayList<Box>(256)
    boxes.add(Box(0, n, pixels.size.toLong()))
    while (boxes.size < 256) {
      // Split the box with the largest (population x colour range) score.
      var best = -1
      var bestScore = 0L
      for (i in boxes.indices) {
        val b = boxes[i]
        if (b.hi - b.lo < 2) continue
        val score = b.count * (longestAxis(colours, b).second + 1)
        if (score > bestScore) {
          bestScore = score
          best = i
        }
      }
      if (best < 0) break
      val b = boxes[best]
      val axis = longestAxis(colours, b).first
      val shift = 10 - axis * 5
      sortRange(colours, b.lo, b.hi, shift)
      // Split at the population median.
      var acc = 0L
      var mid = b.lo
      while (mid < b.hi - 1) {
        acc += histogram[colours[mid]]
        if (acc * 2 >= b.count) break
        mid++
      }
      mid = (mid + 1).coerceIn(b.lo + 1, b.hi - 1)
      var lowCount = 0L
      for (i in b.lo until mid) lowCount += histogram[colours[i]]
      boxes[best] = Box(b.lo, mid, lowCount)
      boxes.add(Box(mid, b.hi, b.count - lowCount))
    }

    val palette = ByteArray(768)
    for ((index, b) in boxes.withIndex()) {
      var r = 0L
      var g = 0L
      var bl = 0L
      var w = 0L
      for (i in b.lo until b.hi) {
        val c = colours[i]
        val h = histogram[c].toLong()
        r += ((c shr 10) and 31) * h
        g += ((c shr 5) and 31) * h
        bl += (c and 31) * h
        w += h
        lookup[c] = index.toByte()
      }
      if (w == 0L) w = 1
      palette[index * 3] = expand5((r / w).toInt()).toByte()
      palette[index * 3 + 1] = expand5((g / w).toInt()).toByte()
      palette[index * 3 + 2] = expand5((bl / w).toInt()).toByte()
    }
    return palette
  }

  private fun expand5(v: Int) = (v shl 3) or (v shr 2)

  /** (axis 0 = red, 1 = green, 2 = blue; its range). */
  private fun longestAxis(colours: IntArray, b: Box): Pair<Int, Int> {
    var rMin = 31; var rMax = 0; var gMin = 31; var gMax = 0; var bMin = 31; var bMax = 0
    for (i in b.lo until b.hi) {
      val c = colours[i]
      val r = (c shr 10) and 31
      val g = (c shr 5) and 31
      val bl = c and 31
      if (r < rMin) rMin = r
      if (r > rMax) rMax = r
      if (g < gMin) gMin = g
      if (g > gMax) gMax = g
      if (bl < bMin) bMin = bl
      if (bl > bMax) bMax = bl
    }
    val rr = rMax - rMin
    // Green counts a bit more: the eye is most sensitive to it.
    val gg = ((gMax - gMin) * 1.2f).toInt()
    val bb = bMax - bMin
    return if (rr >= gg && rr >= bb) 0 to rr else if (gg >= bb) 1 to (gMax - gMin) else 2 to bb
  }

  private fun sortRange(colours: IntArray, lo: Int, hi: Int, shift: Int) {
    // Counting sort on the 5-bit channel value (stable, linear).
    val counts = IntArray(33)
    for (i in lo until hi) counts[((colours[i] shr shift) and 31) + 1]++
    for (i in 1..32) counts[i] += counts[i - 1]
    val tmp = IntArray(hi - lo)
    for (i in lo until hi) {
      val k = (colours[i] shr shift) and 31
      tmp[counts[k]++] = colours[i]
    }
    System.arraycopy(tmp, 0, colours, lo, tmp.size)
  }

  // ---- LZW ------------------------------------------------------------------------------

  private val block = ByteArray(255)
  private var blockLen = 0
  private var bitBuf = 0
  private var bitCount = 0

  private fun lzw(data: ByteArray, minCodeSize: Int) {
    out.write(minCodeSize)
    val clear = 1 shl minCodeSize
    val eoi = clear + 1
    var codeSize = minCodeSize + 1
    var next = eoi + 1
    // Hash table: key = (prefix << 8) | byte, value = code.
    val tableSize = 5003
    val keys = IntArray(tableSize)
    val values = IntArray(tableSize)
    java.util.Arrays.fill(keys, -1)

    blockLen = 0
    bitBuf = 0
    bitCount = 0
    emit(clear, codeSize)
    if (data.isEmpty()) {
      emit(eoi, codeSize)
      flushBits()
      out.write(0)
      return
    }
    var prefix = data[0].toInt() and 0xFF
    for (i in 1 until data.size) {
      val k = data[i].toInt() and 0xFF
      val key = (prefix shl 8) or k
      var h = ((k shl 4) xor prefix) % tableSize
      if (h < 0) h += tableSize
      var found = -1
      while (keys[h] != -1) {
        if (keys[h] == key) {
          found = values[h]
          break
        }
        h = if (h == 0) tableSize - 1 else h - 1
      }
      if (found >= 0) {
        prefix = found
        continue
      }
      emit(prefix, codeSize)
      if (next < 4096) {
        keys[h] = key
        values[h] = next++
        if (next > (1 shl codeSize) && codeSize < 12) codeSize++
      } else {
        emit(clear, codeSize)
        java.util.Arrays.fill(keys, -1)
        codeSize = minCodeSize + 1
        next = eoi + 1
      }
      prefix = k
    }
    emit(prefix, codeSize)
    emit(eoi, codeSize)
    flushBits()
    out.write(0) // block terminator
  }

  private fun emit(code: Int, size: Int) {
    bitBuf = bitBuf or (code shl bitCount)
    bitCount += size
    while (bitCount >= 8) {
      writeByte(bitBuf and 0xFF)
      bitBuf = bitBuf ushr 8
      bitCount -= 8
    }
  }

  private fun flushBits() {
    if (bitCount > 0) writeByte(bitBuf and 0xFF)
    bitBuf = 0
    bitCount = 0
    if (blockLen > 0) {
      out.write(blockLen)
      out.write(block, 0, blockLen)
      blockLen = 0
    }
  }

  private fun writeByte(b: Int) {
    block[blockLen++] = b.toByte()
    if (blockLen == 255) {
      out.write(255)
      out.write(block, 0, 255)
      blockLen = 0
    }
  }
}
