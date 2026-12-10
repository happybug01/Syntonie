package com.syntonie.ui

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.RecyclerView
import com.syntonie.R
import com.syntonie.model.RadioRec
import com.syntonie.model.Track

class RadioAdapter(private val items: List<RadioRec>, private val onClick: (RadioRec) -> Unit) :
  RecyclerView.Adapter<RadioAdapter.VH>() {
  class VH(v: View) : RecyclerView.ViewHolder(v) {
    val name: TextView = v.findViewById(R.id.radioName)
    val meta: TextView = v.findViewById(R.id.radioMeta)
  }
  override fun onCreateViewHolder(p: ViewGroup, t: Int) =
    VH(LayoutInflater.from(p.context).inflate(R.layout.item_radio, p, false))
  override fun getItemCount() = items.size
  override fun onBindViewHolder(h: VH, i: Int) {
    val r = items[i]
    h.name.text = r.name
    h.meta.text = "${r.platform} · animée par ${r.animator} 🎙️"
    h.itemView.setOnClickListener { onClick(r) }
  }
}

class QueueAdapter(private val items: MutableList<Track>, private val onClick: (Int) -> Unit) :
  RecyclerView.Adapter<QueueAdapter.VH>() {
  fun submit(newItems: List<Track>) {
    items.clear(); items.addAll(newItems); notifyDataSetChanged()
  }
  class VH(v: View) : RecyclerView.ViewHolder(v) {
    val art: ImageView = v.findViewById(R.id.qArt)
    val title: TextView = v.findViewById(R.id.qTitle)
    val artist: TextView = v.findViewById(R.id.qArtist)
  }
  override fun onCreateViewHolder(p: ViewGroup, t: Int) =
    VH(LayoutInflater.from(p.context).inflate(R.layout.item_queue, p, false))
  override fun getItemCount() = items.size
  override fun onBindViewHolder(h: VH, i: Int) {
    val t = items[i]
    h.title.text = t.title
    h.artist.text = t.artist
    ImageLoader.load(t.albumArt, h.art)
    h.itemView.setOnClickListener { onClick(h.bindingAdapterPosition) }
  }
}

class ChipAdapter(private val items: List<String>, private val selected: () -> Int, private val onClick: (Int) -> Unit) :
  RecyclerView.Adapter<ChipAdapter.VH>() {
  class VH(v: View) : RecyclerView.ViewHolder(v) { val text: TextView = v as TextView }
  override fun onCreateViewHolder(p: ViewGroup, t: Int): VH {
    val tv = TextView(p.context).apply {
      setPadding(28, 18, 28, 18)
      textSize = 13f
      setTextColor(android.graphics.Color.WHITE)
      val bg = android.graphics.drawable.GradientDrawable()
      bg.cornerRadius = 999f
      background = bg
    }
    tv.layoutParams = ViewGroup.MarginLayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { rightMargin = 16 }
    return VH(tv)
  }
  override fun getItemCount() = items.size
  override fun onBindViewHolder(h: VH, i: Int) {
    h.text.text = items[i]
    val on = i == selected()
    (h.text.background as android.graphics.drawable.GradientDrawable).setColor(
      if (on) 0xFF8B7CF6.toInt() else 0x14FFFFFF.toInt())
    h.text.setOnClickListener { onClick(h.bindingAdapterPosition) }
  }
}
