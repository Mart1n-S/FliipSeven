import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import TargetSelectorModal from '@/presentation/components/TargetSelectorModal.vue'
import { createCardId } from '@/domain/value-objects/CardId'

describe('TargetSelectorModal', () => {
  const choices = [
    { index: 0, pseudo: 'Alice', roundScore: 12 },
    { index: 1, pseudo: 'Bob', roundScore: 30 },
  ]

  it('explains that the target of a Stop card keeps their points', () => {
    const wrapper = mount(TargetSelectorModal, {
      props: {
        card: { id: createCardId('action-freeze-0'), kind: 'action', action: 'freeze' },
        originPseudo: 'Alice',
        choices,
      },
    })

    expect(wrapper.text()).toContain('Carte Stop')
    expect(wrapper.text()).toContain('garde ses points')
    expect(wrapper.text()).not.toMatch(/perdu/i)
  })

  it('emits the chosen seat', async () => {
    const wrapper = mount(TargetSelectorModal, {
      props: {
        card: { id: createCardId('action-flip-three-0'), kind: 'action', action: 'flip-three' },
        originPseudo: 'Alice',
        choices,
      },
    })

    await wrapper.findAll('li button')[1]!.trigger('click')
    expect(wrapper.emitted('select')).toEqual([[1]])
  })
})
