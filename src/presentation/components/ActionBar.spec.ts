import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import ActionBar from '@/presentation/components/ActionBar.vue'

describe('ActionBar', () => {
  it('offers both STOP and ENCORE in normal play', async () => {
    const wrapper = mount(ActionBar, { props: { currentPseudo: 'Alice' } })

    await wrapper.get('[data-testid="stay-button"]').trigger('click')
    await wrapper.get('[data-testid="draw-button"]').trigger('click')

    expect(wrapper.emitted('stay')).toHaveLength(1)
    expect(wrapper.emitted('draw')).toHaveLength(1)
  })

  it('hides STOP during a Trois à la suite: the target must receive the 3 cards', () => {
    const wrapper = mount(ActionBar, { props: { currentPseudo: 'Alice', canStay: false } })

    expect(wrapper.find('[data-testid="stay-button"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="draw-button"]').exists()).toBe(true)
  })

  it('disables every button while a special card waits for its target', () => {
    const wrapper = mount(ActionBar, { props: { currentPseudo: 'Alice', disabled: true } })

    expect(wrapper.get('[data-testid="stay-button"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="draw-button"]').attributes('disabled')).toBeDefined()
  })
})
