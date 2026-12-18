import { PageContainer } from '@/components/ui/page-container'
import { PageHeader } from '@/components/ui/page-header'
import { DesignGallery } from '@/components/design/gallery'

export default function DesignPage() {
  return <main><PageContainer>
    <PageHeader title="Design" description="Shared parts for clear, calm publishing screens." />
    <DesignGallery />
  </PageContainer></main>
}
